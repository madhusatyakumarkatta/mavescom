(function () {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const NUMBER_RE = /^~?\d+(?:[.,]\d+)?$/;
  const SEPARATE_METRIC_RE = /^(?:bleu|accuracy|f1|params|parameters|gpus?|days?|hours?|%|x|×)$/i;
  const ATTACHED_METRIC_RE = /^~?\d+(?:[.,]\d+)?(%|x|×)$/i;
  const CELL_SIZE = 64;

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function shortestAngleDiff(from, to) {
    let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return diff;
  }

  function easeInOutQuad(t) {
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function stripPunctuation(raw) {
    return raw.replace(/^[^\p{L}\p{N}%×]+|[^\p{L}\p{N}%×]+$/gu, '');
  }

  // ---- Spider Physics & Rendering ----
  const RIGHT_LEGS = [
    { index: 1, hipF: 0.12, hipS: 0.13, restF: 0.6, restS: 0.72, poleDeg: 18 },
    { index: 2, hipF: 0.05, hipS: 0.17, restF: 0.2, restS: 0.98, poleDeg: 58 },
    { index: 3, hipF: -0.03, hipS: 0.17, restF: -0.2, restS: 0.98, poleDeg: 124 },
    { index: 4, hipF: -0.1, hipS: 0.13, restF: -0.56, restS: 0.76, poleDeg: 166 },
  ];

  const LEG_SPECS = [
    ...RIGHT_LEGS.map((l) => ({
      side: 'L',
      index: l.index,
      group: l.index === 1 || l.index === 3 ? 0 : 1,
      hipF: l.hipF,
      hipS: -l.hipS,
      restF: l.restF,
      restS: -l.restS,
      poleAngle: (-l.poleDeg * Math.PI) / 180,
    })),
    ...RIGHT_LEGS.map((l) => ({
      side: 'R',
      index: l.index,
      group: l.index === 2 || l.index === 4 ? 0 : 1,
      hipF: l.hipF,
      hipS: l.hipS,
      restF: l.restF,
      restS: l.restS,
      poleAngle: (l.poleDeg * Math.PI) / 180,
    })),
  ];

  class Spider {
    constructor(startX, startY, lineHeight, seed) {
      this.x = startX;
      this.y = startY;
      this.vx = 0;
      this.vy = 0;
      this.heading = -Math.PI / 2;
      this.speedSetting = 0.65;
      this.silkAnchorX = startX;
      this.smoothTarget = null;
      this.lastGroup = 0;
      this.activeGroup = null;
      this.stoppedElapsed = 999;
      this.wasMoving = false;
      this.maxObservedSpeed = 0;
      this.rng = mulberry32(seed || 1337);

      this.setLineHeight(lineHeight);
      this.legs = LEG_SPECS.map((spec) => {
        const hip = this.localToWorld(spec.hipF * this.L, spec.hipS * this.L);
        const foot = this.localToWorld(spec.restF * this.R, spec.restS * this.R);
        const knee = this.solveIK(hip, foot, spec.poleAngle);
        return {
          spec,
          foot,
          knee,
          hip,
          stepping: false,
          stepStart: { x: foot.x, y: foot.y },
          stepJitter: { x: 0, y: 0 },
          stepElapsed: 0,
          stepDuration: 0.1,
          liftProgress: 0,
        };
      });
    }

    setLineHeight(lh) {
      this.lineHeight = lh;
      this.L = lh * 0.52;
      this.R = 2.95 * this.L;
      this.thigh = 0.7 * this.R;
      this.shin = 0.66 * this.R;
      this.fullLength = this.thigh + this.shin;
    }

    localToWorld(forward, side) {
      const fx = Math.cos(this.heading);
      const fy = Math.sin(this.heading);
      const rx = -fy;
      const ry = fx;
      return {
        x: this.x + forward * fx + side * rx,
        y: this.y + forward * fy + side * ry,
      };
    }

    solveIK(hip, foot, poleAngle) {
      const dx = foot.x - hip.x;
      const dy = foot.y - hip.y;
      const rawD = Math.hypot(dx, dy);
      const minD = Math.abs(this.thigh - this.shin) + 0.001;
      const maxD = this.fullLength - 0.001;
      const d = clamp(rawD, minD, maxD);

      const baseAngle = rawD > 1e-5 ? Math.atan2(dy, dx) : this.heading + poleAngle;
      const cosA = clamp(
        (this.thigh * this.thigh + d * d - this.shin * this.shin) / (2 * this.thigh * d),
        -1,
        1
      );
      const A = Math.acos(cosA);

      const a1 = baseAngle + A;
      const a2 = baseAngle - A;
      const k1x = hip.x + Math.cos(a1) * this.thigh;
      const k1y = hip.y + Math.sin(a1) * this.thigh;
      const k2x = hip.x + Math.cos(a2) * this.thigh;
      const k2y = hip.y + Math.sin(a2) * this.thigh;

      const poleWorld = this.heading + poleAngle;
      const px = Math.cos(poleWorld);
      const py = Math.sin(poleWorld);

      const dot1 = (k1x - hip.x) * px + (k1y - hip.y) * py;
      const dot2 = (k2x - hip.x) * px + (k2y - hip.y) * py;
      return dot1 >= dot2 ? { x: k1x, y: k1y } : { x: k2x, y: k2y };
    }

    computeStepTarget(leg, hip, durationEst, jitter) {
      const rest = this.localToWorld(leg.spec.restF * this.R, leg.spec.restS * this.R);
      const leadScale = durationEst * 0.6 + 0.05;
      let leadX = this.vx * leadScale;
      let leadY = this.vy * leadScale;
      const leadMag = Math.hypot(leadX, leadY);
      const maxLead = 0.45 * this.R;
      if (leadMag > maxLead) {
        const s = maxLead / leadMag;
        leadX *= s;
        leadY *= s;
      }

      let tx = rest.x + leadX + jitter.x;
      let ty = rest.y + leadY + jitter.y;

      const dx = tx - hip.x;
      const dy = ty - hip.y;
      const dist = Math.hypot(dx, dy);
      const maxReach = 0.9 * this.fullLength;
      if (dist > maxReach) {
        const s = maxReach / dist;
        tx = hip.x + dx * s;
        ty = hip.y + dy * s;
      }
      return { x: tx, y: ty };
    }

    beginLegStep(leg, baseStepDur) {
      leg.stepping = true;
      leg.stepElapsed = 0;
      leg.stepDuration = baseStepDur * lerp(0.9, 1.1, this.rng());
      leg.stepStart = { x: leg.foot.x, y: leg.foot.y };
      const angle = this.rng() * Math.PI * 2;
      const rad = this.rng() * 0.05 * this.R;
      leg.stepJitter = { x: Math.cos(angle) * rad, y: Math.sin(angle) * rad };
      leg.liftProgress = 0;
    }

    update(dt, target) {
      if (dt <= 0) return;

      const sp = clamp(this.speedSetting, 0, 1);
      const maxSpeed = lerp(380, 1300, sp);

      if (target) {
        if (!this.smoothTarget) {
          this.smoothTarget = { x: target.x, y: target.y };
        } else {
          const tau = lerp(0.12, 0.035, sp);
          const alpha = 1 - Math.exp(-dt / tau);
          this.smoothTarget.x += (target.x - this.smoothTarget.x) * alpha;
          this.smoothTarget.y += (target.y - this.smoothTarget.y) * alpha;
        }

        const omega = lerp(3.2, 11, sp);
        const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
        const subDt = dt / steps;

        for (let i = 0; i < steps; i++) {
          const ax = omega * omega * (this.smoothTarget.x - this.x) - 2 * omega * this.vx;
          const ay = omega * omega * (this.smoothTarget.y - this.y) - 2 * omega * this.vy;
          this.vx += ax * subDt;
          this.vy += ay * subDt;

          const vMag = Math.hypot(this.vx, this.vy);
          if (vMag > maxSpeed) {
            const s = maxSpeed / vMag;
            this.vx *= s;
            this.vy *= s;
          }

          this.x += this.vx * subDt;
          this.y += this.vy * subDt;
        }

        const distToTarget = Math.hypot(this.smoothTarget.x - this.x, this.smoothTarget.y - this.y);
        const vMag = Math.hypot(this.vx, this.vy);
        if (distToTarget < 0.75 && vMag < 6) {
          this.x = this.smoothTarget.x;
          this.y = this.smoothTarget.y;
          this.vx = 0;
          this.vy = 0;
        }
      } else {
        this.smoothTarget = null;
        const decay = Math.exp(-9 * dt);
        this.vx *= decay;
        this.vy *= decay;
        if (Math.hypot(this.vx, this.vy) < 4) {
          this.vx = 0;
          this.vy = 0;
        }
        this.x += this.vx * dt;
        this.y += this.vy * dt;
      }

      const speedMag = Math.hypot(this.vx, this.vy);
      if (speedMag > this.maxObservedSpeed) this.maxObservedSpeed = speedMag;

      if (speedMag > 25) {
        const targetHeading = Math.atan2(this.vy, this.vx);
        const turnRate = lerp(5, 13, clamp(speedMag / 420, 0, 1));
        const diff = shortestAngleDiff(this.heading, targetHeading);
        this.heading += diff * (1 - Math.exp(-turnRate * dt));
      }

      if (speedMag > 12) {
        this.wasMoving = true;
        this.stoppedElapsed = 0;
      } else if (this.wasMoving) {
        this.stoppedElapsed += dt;
      }

      const silkAlpha = 1 - Math.exp(-dt / 0.3);
      this.silkAnchorX += (this.x - this.silkAnchorX) * silkAlpha;

      for (const leg of this.legs) {
        leg.hip = this.localToWorld(leg.spec.hipF * this.L, leg.spec.hipS * this.L);
      }

      const baseStepDur = lerp(0.17, 0.062, Math.pow(clamp(speedMag / 800, 0, 1), 0.7));

      for (const leg of this.legs) {
        if (!leg.stepping) continue;
        leg.stepElapsed += dt;
        const t = clamp(leg.stepElapsed / leg.stepDuration, 0, 1);
        const targetPos = this.computeStepTarget(leg, leg.hip, leg.stepDuration, leg.stepJitter);

        if (t >= 1) {
          leg.foot = targetPos;
          leg.stepping = false;
          leg.liftProgress = 0;
        } else {
          const e = easeInOutQuad(t);
          const bx = lerp(leg.stepStart.x, targetPos.x, e);
          const by = lerp(leg.stepStart.y, targetPos.y, e);
          const ox = bx - leg.hip.x;
          const oy = by - leg.hip.y;
          const od = Math.hypot(ox, oy) || 1;
          const arc = Math.sin(Math.PI * t) * 0.09 * this.R;
          const lift = Math.sin(Math.PI * t) * 0.05 * this.R;
          leg.foot = { x: bx + (ox / od) * arc, y: by + (oy / od) * arc - lift };
          leg.liftProgress = Math.sin(Math.PI * t);
        }
      }

      if (this.activeGroup !== null) {
        const stillStepping = this.legs.some((l) => l.spec.group === this.activeGroup && l.stepping);
        if (!stillStepping) {
          this.lastGroup = this.activeGroup;
          this.activeGroup = null;
        }
      }

      for (const leg of this.legs) {
        if (leg.stepping) continue;
        const d = Math.hypot(leg.foot.x - leg.hip.x, leg.foot.y - leg.hip.y);
        if (d > 0.985 * this.fullLength) {
          this.beginLegStep(leg, baseStepDur);
        }
      }

      const threshold =
        speedMag <= 12 && this.wasMoving && this.stoppedElapsed < 0.9 ? 0.1 * this.R : 0.3 * this.R;

      if (this.activeGroup === null) {
        const needs = [0, 0];
        const legNeeds = this.legs.map((leg) => {
          const tgt = this.computeStepTarget(leg, leg.hip, baseStepDur, { x: 0, y: 0 });
          const dist = Math.hypot(leg.foot.x - tgt.x, leg.foot.y - tgt.y);
          const n = dist / threshold;
          if (n > needs[leg.spec.group]) needs[leg.spec.group] = n;
          return n;
        });

        const otherGroup = this.lastGroup === 0 ? 1 : 0;
        let chosenGroup = null;
        if (needs[otherGroup] >= 1.0) chosenGroup = otherGroup;
        else if (needs[this.lastGroup] >= 1.15) chosenGroup = this.lastGroup;

        if (chosenGroup !== null) {
          let anyStarted = false;
          for (let idx = 0; idx < this.legs.length; idx++) {
            const leg = this.legs[idx];
            if (leg.spec.group === chosenGroup && !leg.stepping && legNeeds[idx] >= 0.3) {
              this.beginLegStep(leg, baseStepDur);
              anyStarted = true;
            }
          }
          if (anyStarted) this.activeGroup = chosenGroup;
        }
      }

      for (const leg of this.legs) {
        leg.knee = this.solveIK(leg.hip, leg.foot, leg.spec.poleAngle);
      }
    }

    draw(ctx, scrollX, scrollY, isDark) {
      ctx.save();
      ctx.translate(-scrollX, -scrollY);

      const abdCenter = this.localToWorld(-0.86 * this.L, 0);
      const headCenter = this.localToWorld(0.16 * this.L, 0);

      // 1. Smoked-glass web lines
      ctx.beginPath();
      for (const leg of this.legs) {
        ctx.moveTo(this.x, this.y);
        ctx.lineTo(leg.knee.x, leg.knee.y);
      }
      for (let i = 0; i < 3; i++) {
        ctx.moveTo(this.legs[i].knee.x, this.legs[i].knee.y);
        ctx.lineTo(this.legs[i + 1].knee.x, this.legs[i + 1].knee.y);
      }
      for (let i = 4; i < 7; i++) {
        ctx.moveTo(this.legs[i].knee.x, this.legs[i].knee.y);
        ctx.lineTo(this.legs[i + 1].knee.x, this.legs[i + 1].knee.y);
      }
      ctx.strokeStyle = isDark ? 'rgba(156, 163, 175, 0.3)' : 'rgba(75, 85, 99, 0.22)';
      ctx.lineWidth = 0.85;
      ctx.stroke();

      // 2. Translucent smoked-glass legs
      ctx.beginPath();
      for (const leg of this.legs) {
        ctx.moveTo(leg.hip.x, leg.hip.y);
        ctx.lineTo(leg.knee.x, leg.knee.y);
        ctx.lineTo(leg.foot.x, leg.foot.y);
      }
      ctx.strokeStyle = isDark ? 'rgba(209, 213, 219, 0.62)' : 'rgba(55, 65, 81, 0.52)';
      ctx.lineWidth = 1.25;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();

      // 3. Frosted joint dots
      ctx.fillStyle = isDark ? 'rgba(229, 231, 235, 0.85)' : 'rgba(31, 41, 55, 0.72)';
      for (const leg of this.legs) {
        ctx.beginPath();
        ctx.arc(leg.knee.x, leg.knee.y, 1.4, 0, Math.PI * 2);
        ctx.fill();

        const footRadius = 1.35 + 0.45 * leg.liftProgress;
        ctx.beginPath();
        ctx.arc(leg.foot.x, leg.foot.y, footRadius, 0, Math.PI * 2);
        ctx.fill();
      }

      // 4. Glass pedipalps
      ctx.beginPath();
      for (const sign of [-1, 1]) {
        const p0 = this.localToWorld(0.38 * this.L, sign * 0.08 * this.L);
        const p1 = this.localToWorld(0.54 * this.L, sign * 0.15 * this.L);
        const p2 = this.localToWorld(0.66 * this.L, sign * 0.11 * this.L);
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
      }
      ctx.strokeStyle = isDark ? 'rgba(229, 231, 235, 0.8)' : 'rgba(31, 41, 55, 0.68)';
      ctx.lineWidth = 1.25;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();

      // 6. Smoked-Glass Abdomen
      ctx.save();
      ctx.translate(abdCenter.x, abdCenter.y);
      ctx.rotate(this.heading);
      const abdRx = 0.94 * this.L;
      const abdRy = 0.44 * this.L;
      ctx.beginPath();
      ctx.ellipse(0, 0, abdRx, abdRy, 0, 0, Math.PI * 2);
      const abdGrad = ctx.createRadialGradient(-0.2 * abdRx, -0.2 * abdRy, 0, 0, 0, abdRx);
      if (isDark) {
        abdGrad.addColorStop(0, 'rgba(229, 231, 235, 0.42)');
        abdGrad.addColorStop(0.7, 'rgba(156, 163, 175, 0.18)');
        abdGrad.addColorStop(1, 'rgba(75, 85, 99, 0.1)');
      } else {
        abdGrad.addColorStop(0, 'rgba(107, 114, 128, 0.48)');
        abdGrad.addColorStop(0.7, 'rgba(55, 65, 81, 0.22)');
        abdGrad.addColorStop(1, 'rgba(31, 41, 55, 0.12)');
      }
      ctx.fillStyle = abdGrad;
      ctx.fill();
      ctx.strokeStyle = isDark ? 'rgba(229, 231, 235, 0.72)' : 'rgba(31, 41, 55, 0.6)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Specular glass sheen fixed to screen top-left
      ctx.clip();
      ctx.rotate(-this.heading);
      const hlX = -0.32 * this.L;
      const hlY = -0.22 * this.L;
      const hlR = 0.85 * this.L;
      const hlGrad = ctx.createRadialGradient(hlX, hlY, 0, hlX, hlY, hlR);
      hlGrad.addColorStop(0, 'rgba(255, 255, 255, 0.5)');
      hlGrad.addColorStop(0.35, 'rgba(255, 255, 255, 0.15)');
      hlGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = hlGrad;
      ctx.beginPath();
      ctx.arc(hlX, hlY, hlR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 7. Smoked-Glass Head
      ctx.save();
      ctx.translate(headCenter.x, headCenter.y);
      ctx.rotate(this.heading);
      ctx.beginPath();
      ctx.ellipse(0, 0, 0.3 * this.L, 0.26 * this.L, 0, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? 'rgba(209, 213, 219, 0.32)' : 'rgba(75, 85, 99, 0.38)';
      ctx.fill();
      ctx.strokeStyle = isDark ? 'rgba(229, 231, 235, 0.72)' : 'rgba(31, 41, 55, 0.6)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();

      ctx.restore();
    }
  }

  // ---- Word Wrapping & Important-Line Mark Engine ----
  const ALL_MARK_CLASSES = ['sp-imp-line', 'sp-imp-term', 'sp-imp-metric'];

  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'CODE', 'PRE', 'MATH', 'INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'SVG', 'CANVAS', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);

  const IMPORTANT_CUES = [
    /\bthe big idea\b/i,
    /\bthe whole idea\b/i,
    /\bkey takeaway\b/i,
    /\bbiggest takeaway\b/i,
    /\bmost important\b/i,
    /\bin plain english\b/i,
    /\bflips that around\b/i,
    /\bthe core trick\b/i,
    /\bwe propose\b/i,
    /\bwe introduce\b/i,
    /\bwe present\b/i,
    /\bwon on average\b/i,
    /\bthat intuition\b/i,
    /\bspecial cases of\b/i,
    /\breally want is\b/i,
    /\bsometimes the best\b/i,
    /\bsolves a genuine\b/i,
    /\bspecializing in\b/i,
    /\bopen to\b/i,
    /\bstick with\b/i,
    /\breach for\b/i,
    /\btraining kills diversity\b/i,
    /\brelies on a simple\b/i,
    /\bwhat does .* actually do\b/i,
    /\bsuper-smart translator\b/i,
  ];

  const ABBREV_RE = /^(?:e\.g\.|i\.e\.|et|al\.|vs\.|vol\.|no\.|pp\.|dec\.|jan\.|fig\.|sec\.|dr\.)$/i;

  function wrapWordsInContainer(rootEl) {
    let wordCounter = 0;
    let paraCounter = 0;
    let emphGroupCounter = 1;
    const blockParaMap = new WeakMap();
    const emphElementMap = new WeakMap();

    function getParaId(node) {
      let cur = node.parentElement;
      while (cur && cur !== rootEl) {
        if (cur.matches('p, li, blockquote, .border-l-2, .container, a')) {
          if (!blockParaMap.has(cur)) {
            blockParaMap.set(cur, paraCounter++);
          }
          return blockParaMap.get(cur);
        }
        cur = cur.parentElement;
      }
      return 0;
    }

    function getEmphGroup(node) {
      let cur = node.parentElement;
      while (cur && cur !== rootEl) {
        if (
          cur.tagName === 'STRONG' ||
          cur.tagName === 'B' ||
          cur.classList.contains('underlined')
        ) {
          if (!emphElementMap.has(cur)) {
            emphElementMap.set(cur, emphGroupCounter++);
          }
          return emphElementMap.get(cur);
        }
        cur = cur.parentElement;
      }
      return 0;
    }

    const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !/\S/.test(node.nodeValue)) return NodeFilter.FILTER_REJECT;
        let el = node.parentElement;
        while (el && el !== rootEl) {
          if (SKIP_TAGS.has(el.tagName)) return NodeFilter.FILTER_REJECT;
          if (
            el.classList.contains('katex') ||
            el.classList.contains('timeline-container') ||
            el.classList.contains('sp-w')
          ) {
            return NodeFilter.FILTER_REJECT;
          }
          el = el.parentElement;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });

    const textNodes = [];
    let current;
    while ((current = walker.nextNode())) {
      textNodes.push(current);
    }

    for (const txtNode of textNodes) {
      const pId = getParaId(txtNode);
      const emphId = getEmphGroup(txtNode);
      const inQuote = Boolean(txtNode.parentElement && txtNode.parentElement.closest('blockquote'));
      const parts = txtNode.nodeValue.split(/(\s+)/);
      const frag = document.createDocumentFragment();
      for (const part of parts) {
        if (!part) continue;
        if (/^\s+$/.test(part)) {
          frag.appendChild(document.createTextNode(part));
        } else {
          const span = document.createElement('span');
          span.className = 'sp-w';
          span.dataset.i = String(wordCounter++);
          span.dataset.p = String(pId);
          if (emphId) span.dataset.eg = String(emphId);
          if (inQuote) span.dataset.q = '1';
          span.textContent = part;
          frag.appendChild(span);
        }
      }
      txtNode.parentNode.replaceChild(frag, txtNode);
    }
  }

  class MarkEngine {
    constructor(contentEl, popHostEl) {
      this.contentEl = contentEl;
      this.popHostEl = popHostEl;
      this.words = [];
      this.groups = new Map(); // groupId -> { kind: 'line'|'term'|'metric', words: WordBox[], triggered: boolean }
      this.grid = new Map();
      this.armed = false;
      this.clearedAnchor = null;
      this.pendingActions = [];
      this.activePopNodes = new Set();
      this.nowMs = 0;
      this.scrollX = 0;
      this.scrollY = 0;

      this.initWords();
      this.measureAll();
    }

    initWords() {
      const spans = Array.from(this.contentEl.querySelectorAll('span.sp-w'));
      this.words = spans.map((el, idx) => {
        const text = el.textContent || '';
        const stripped = stripPunctuation(text);
        const paraId = Number(el.dataset.p || '0');
        const emphGroup = Number(el.dataset.eg || '0');
        const inQuote = el.dataset.q === '1';
        const attached = ATTACHED_METRIC_RE.test(stripped);
        return {
          el,
          index: idx,
          paraId,
          emphGroup,
          inQuote,
          raw: text,
          stripped,
          keyResultRole: attached ? 'attached' : 'none',
          keyResultPartner: null,
          groupIds: [],
          impStyle: null, // 'sp-imp-line' | 'sp-imp-term' | 'sp-imp-metric'
          x: 0,
          y: 0,
          w: 0,
          h: 0,
          cx: 0,
          cy: 0,
          multiLine: false,
          decided: false,
          marked: false,
        };
      });

      // 1. Pair numeric key results (e.g., "28.4 BLEU", "3 GB", "144%", "2025–2029")
      for (let i = 0; i < this.words.length - 1; i++) {
        if (this.words[i].paraId !== this.words[i + 1].paraId) continue;
        if (NUMBER_RE.test(this.words[i].stripped) && SEPARATE_METRIC_RE.test(this.words[i + 1].stripped)) {
          this.words[i].keyResultRole = 'num';
          this.words[i].keyResultPartner = i + 1;
          this.words[i + 1].keyResultRole = 'unit';
          this.words[i + 1].keyResultPartner = i;
        }
      }

      let nextGroupId = 1;
      const addGroup = (kind, wordList) => {
        if (wordList.length === 0) return;
        const gid = nextGroupId++;
        this.groups.set(gid, { kind, words: wordList, triggered: false });
        for (const wb of wordList) {
          wb.groupIds.push(gid);
        }
      };

      // Assign metric styles and groups
      for (let i = 0; i < this.words.length; i++) {
        const wb = this.words[i];
        if (wb.keyResultRole === 'attached') {
          wb.impStyle = 'sp-imp-metric';
          addGroup('metric', [wb]);
        } else if (wb.keyResultRole === 'num' && wb.keyResultPartner !== null) {
          const partner = this.words[wb.keyResultPartner];
          wb.impStyle = 'sp-imp-metric';
          partner.impStyle = 'sp-imp-metric';
          addGroup('metric', [wb, partner]);
        }
      }

      // 2. Partition each paragraph into sentences and pick genuinely important lines
      const byPara = new Map();
      for (const wb of this.words) {
        let arr = byPara.get(wb.paraId);
        if (!arr) {
          arr = [];
          byPara.set(wb.paraId, arr);
        }
        arr.push(wb);
      }

      for (const paraWords of byPara.values()) {
        const sentences = [];
        let cur = [];
        for (let i = 0; i < paraWords.length; i++) {
          const wb = paraWords[i];
          cur.push(wb);
          const endsSentence = /[.!?]["')\]]*$/.test(wb.raw) && !ABBREV_RE.test(wb.raw);
          if (endsSentence || i === paraWords.length - 1) {
            sentences.push(cur);
            cur = [];
          }
        }

        const scored = sentences.map((sent) => {
          const text = sent.map((w) => w.raw).join(' ');
          const isQuote = sent.some((w) => w.inQuote);
          let score = 0;
          if (isQuote) score += 10;
          for (const cue of IMPORTANT_CUES) {
            if (cue.test(text)) score += 3;
          }
          const emphWords = sent.filter((w) => w.emphGroup > 0).length;
          const metricWords = sent.filter((w) => w.keyResultRole !== 'none').length;
          if (emphWords >= 2) score += 2;
          if (metricWords >= 1 && emphWords >= 1) score += 2;
          // Prefer concise, punchy takeaway lines (4..30 words)
          if (sent.length < 4 || sent.length > 32) score -= 2;
          return { sent, score };
        });

        scored.sort((a, b) => b.score - a.score);
        let picked = 0;
        for (const item of scored) {
          if (item.score < 3 || picked >= 1) break;
          for (const wb of item.sent) {
            if (!wb.impStyle) wb.impStyle = 'sp-imp-line';
          }
          addGroup('line', item.sent);
          picked += 1;
        }
      }

      // 3. Group explicitly emphasized terms (<strong>, <b>, .underlined)
      const byEmph = new Map();
      for (const wb of this.words) {
        if (wb.emphGroup > 0) {
          let arr = byEmph.get(wb.emphGroup);
          if (!arr) {
            arr = [];
            byEmph.set(wb.emphGroup, arr);
          }
          arr.push(wb);
        }
      }
      for (const termWords of byEmph.values()) {
        for (const wb of termWords) {
          if (wb.impStyle !== 'sp-imp-metric') {
            wb.impStyle = 'sp-imp-term';
          }
        }
        addGroup('term', termWords);
      }
    }

    measureAll() {
      this.grid.clear();
      const sx = window.scrollX;
      const sy = window.scrollY;
      for (const wb of this.words) {
        const rect = wb.el.getBoundingClientRect();
        wb.x = rect.left + sx;
        wb.y = rect.top + sy;
        wb.w = rect.width;
        wb.h = rect.height;
        wb.cx = wb.x + wb.w * 0.5;
        wb.cy = wb.y + wb.h * 0.5;
        wb.multiLine = wb.el.getClientRects().length > 1;

        const gx0 = Math.floor(wb.x / CELL_SIZE);
        const gx1 = Math.floor((wb.x + wb.w) / CELL_SIZE);
        const gy0 = Math.floor(wb.y / CELL_SIZE);
        const gy1 = Math.floor((wb.y + wb.h) / CELL_SIZE);
        for (let gx = gx0; gx <= gx1; gx++) {
          for (let gy = gy0; gy <= gy1; gy++) {
            const key = gx + ',' + gy;
            let bucket = this.grid.get(key);
            if (!bucket) {
              bucket = [];
              this.grid.set(key, bucket);
            }
            bucket.push(wb);
          }
        }
      }
    }

    clearMarks(spiderX, spiderY) {
      for (const act of this.pendingActions) act.cancelled = true;
      this.pendingActions = [];
      for (const pop of this.activePopNodes) pop.remove();
      this.activePopNodes.clear();

      for (const group of this.groups.values()) {
        group.triggered = false;
      }
      for (const wb of this.words) {
        wb.el.classList.remove(...ALL_MARK_CLASSES);
        wb.decided = false;
        wb.marked = false;
      }
      this.clearedAnchor = { x: spiderX, y: spiderY };
    }

    schedule(delayMs, fn) {
      if (delayMs <= 0) {
        fn();
        return;
      }
      this.pendingActions.push({ runAt: this.nowMs + delayMs, cancelled: false, fn });
    }

    flushPending() {
      if (this.pendingActions.length === 0) return;
      const remaining = [];
      for (const act of this.pendingActions) {
        if (act.cancelled) continue;
        if (this.nowMs >= act.runAt) act.fn();
        else remaining.push(act);
      }
      this.pendingActions = remaining;
    }

    applyImportantWord(wb, delayMs) {
      if (!wb.impStyle || wb.marked) return;
      wb.marked = true;
      const cls = wb.impStyle;
      this.schedule(delayMs, () => {
        if (!wb.marked) return;
        if (!wb.multiLine) {
          const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
          const pop = document.createElement('div');
          pop.className = 'sp-mark-pop';
          pop.style.left = wb.x - this.scrollX + 'px';
          pop.style.top = wb.y - this.scrollY + 'px';
          pop.style.width = wb.w + 'px';
          pop.style.height = wb.h + 'px';
          if (cls === 'sp-imp-metric') {
            pop.style.backgroundColor = isDark ? 'rgba(167, 139, 250, 0.55)' : 'rgba(76, 29, 149, 0.45)';
          } else if (cls === 'sp-imp-term') {
            pop.style.backgroundColor = isDark ? 'rgba(196, 181, 253, 0.2)' : 'rgba(91, 33, 182, 0.16)';
            pop.style.border = isDark ? '1px solid rgba(196, 181, 253, 0.4)' : '1px solid rgba(91, 33, 182, 0.32)';
          } else {
            pop.style.backgroundColor = isDark ? 'rgba(167, 139, 250, 0.14)' : 'rgba(109, 40, 217, 0.12)';
          }
          this.popHostEl.appendChild(pop);
          this.activePopNodes.add(pop);

          this.schedule(110, () => {
            pop.remove();
            this.activePopNodes.delete(pop);
            if (wb.marked) wb.el.classList.add(cls);
          });
        } else {
          wb.el.classList.add(cls);
        }
      });
    }

    decideWord(wb) {
      if (wb.decided) return;
      wb.decided = true;
      if (wb.groupIds.length === 0) return;

      for (const gid of wb.groupIds) {
        const group = this.groups.get(gid);
        if (!group || group.triggered) continue;
        group.triggered = true;
        const stepMs = Math.min(22, Math.max(8, Math.floor(300 / Math.max(1, group.words.length))));
        group.words.forEach((gw, idx) => {
          gw.decided = true;
          this.applyImportantWord(gw, idx * stepMs);
        });
      }
    }

    update(dtMs, spiderX, spiderY, spiderMaxSpeed, lineHeight) {
      this.nowMs += dtMs;
      this.flushPending();

      if (!this.armed) {
        if (spiderMaxSpeed > 30) this.armed = true;
        else return;
      }

      if (this.clearedAnchor) {
        if (Math.hypot(spiderX - this.clearedAnchor.x, spiderY - this.clearedAnchor.y) < 1.5 * lineHeight) {
          return;
        }
        this.clearedAnchor = null;
      }

      const rx = 4.025 * lineHeight;
      const ry = 2.3 * lineHeight;
      const minGx = Math.floor((spiderX - rx) / CELL_SIZE);
      const maxGx = Math.floor((spiderX + rx) / CELL_SIZE);
      const minGy = Math.floor((spiderY - ry) / CELL_SIZE);
      const maxGy = Math.floor((spiderY + ry) / CELL_SIZE);

      const seen = new Set();
      const reached = [];
      for (let gx = minGx; gx <= maxGx; gx++) {
        for (let gy = minGy; gy <= maxGy; gy++) {
          const bucket = this.grid.get(gx + ',' + gy);
          if (!bucket) continue;
          for (const wb of bucket) {
            if (wb.decided || seen.has(wb.index)) continue;
            seen.add(wb.index);
            const nx = (wb.cx - spiderX) / rx;
            const ny = (wb.cy - spiderY) / ry;
            if (nx * nx + ny * ny <= 1) reached.push(wb);
          }
        }
      }

      if (reached.length > 0) {
        reached.sort((a, b) => a.index - b.index);
        for (const wb of reached) this.decideWord(wb);
      }
    }
  }

  // ---- Auto Crawl ----
  class AutoCrawl {
    constructor(contentEl, lineHeight) {
      this.contentEl = contentEl;
      this.lineHeight = lineHeight;
      this.active = false;
      this.blocks = [];
      this.waypoints = [];
      this.wpIndex = 0;
      this.walkerX = 0;
      this.walkerY = 0;
      this.walkerHeading = 0;
      this.pauseRemaining = 0;
      this.breathTime = 0;
      this.rngState = 98765;
      this.measureBlocks();
    }

    rand() {
      this.rngState = (this.rngState + 0x6d2b79f5) | 0;
      let t = Math.imul(this.rngState ^ (this.rngState >>> 15), 1 | this.rngState);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    measureBlocks() {
      const sx = window.scrollX;
      const sy = window.scrollY;
      const els = Array.from(
        this.contentEl.querySelectorAll('p, li, .border-l-2, a.container, div.border-neutral-300')
      ).filter((el) => el.querySelector('span.sp-w'));

      const out = [];
      for (const el of els) {
        // Skip outer wrappers if they contain child crawl blocks
        if (el.querySelector('p, li')) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 12 || r.height < 8) continue;
        out.push({ x: r.left + sx, y: r.top + sy, w: r.width, h: r.height });
      }
      this.blocks = out;
    }

    buildWaypoints(startBlockIdx, startBandIdx) {
      this.waypoints = [];
      const lh = this.lineHeight;
      const bandStep = 2.8 * lh;

      for (let bi = startBlockIdx; bi < this.blocks.length; bi++) {
        const blk = this.blocks[bi];
        const bands = [];
        if (blk.h <= bandStep * 0.9) {
          bands.push(blk.y + blk.h * 0.5);
        } else {
          let y = blk.y + Math.min(0.9 * lh, blk.h * 0.3);
          const endY = blk.y + blk.h - Math.min(0.4 * lh, blk.h * 0.15);
          while (y <= endY + 0.5) {
            const jitter = (this.rand() - 0.5) * 0.5 * lh;
            bands.push(clamp(y + jitter, blk.y + 0.3 * lh, blk.y + blk.h - 0.2 * lh));
            y += bandStep;
          }
          if (bands.length === 0) bands.push(blk.y + blk.h * 0.5);
        }

        const firstBand = bi === startBlockIdx ? Math.min(startBandIdx, bands.length - 1) : 0;
        for (let bIdx = firstBand; bIdx < bands.length; bIdx++) {
          const bandY = bands[bIdx];
          const leftInset = (0.01 + this.rand() * 0.06) * blk.w;
          const rightInset = (0.01 + this.rand() * 0.06) * blk.w;
          const xStart = blk.x + leftInset;
          const xEnd = Math.max(xStart + 20, blk.x + blk.w - rightInset);
          const span = xEnd - xStart;
          const stepPx = lerp(120, 200, this.rand());
          const segments = Math.max(1, Math.round(span / stepPx));

          for (let s = 0; s <= segments; s++) {
            const t = s / segments;
            const x = lerp(xStart, xEnd, t);
            const drift = (this.rand() * 2 - 1) * 0.9 * lh;
            const isLast = s === segments;
            const pauseAfter = isLast && this.rand() < 0.15 ? lerp(0.15, 0.45, this.rand()) : 0;
            this.waypoints.push({
              x,
              y: bandY + drift,
              blockIndex: bi,
              bandIndex: bIdx,
              isReturn: false,
              pauseAfter,
            });
          }

          const hasNextBand = bIdx + 1 < bands.length;
          const nextBandY = hasNextBand
            ? bands[bIdx + 1]
            : bi + 1 < this.blocks.length
              ? this.blocks[bi + 1].y + Math.min(0.9 * lh, this.blocks[bi + 1].h * 0.3)
              : null;

          if (nextBandY !== null) {
            const nextLeft = hasNextBand
              ? blk.x + (0.01 + this.rand() * 0.06) * blk.w
              : this.blocks[bi + 1].x + (0.01 + this.rand() * 0.06) * this.blocks[bi + 1].w;
            this.waypoints.push({
              x: lerp(xEnd, nextLeft, 0.5) + (this.rand() - 0.5) * 40,
              y: lerp(bandY, nextBandY, 0.5) + 0.35 * lh,
              blockIndex: bi,
              bandIndex: bIdx,
              isReturn: true,
              pauseAfter: 0,
            });
          }
        }
      }
    }

    start(spiderX, spiderY) {
      this.measureBlocks();
      if (this.blocks.length === 0) {
        this.active = false;
        return;
      }
      let bestBlock = 0;
      let bestDist = Infinity;
      for (let i = 0; i < this.blocks.length; i++) {
        const b = this.blocks[i];
        const cx = clamp(spiderX, b.x, b.x + b.w);
        const cy = clamp(spiderY, b.y, b.y + b.h);
        const d = Math.hypot(cx - spiderX, cy - spiderY);
        if (d < bestDist) {
          bestDist = d;
          bestBlock = i;
        }
      }
      const blk = this.blocks[bestBlock];
      const estBand = Math.floor(Math.max(0, spiderY - blk.y) / (2.8 * this.lineHeight));
      this.buildWaypoints(bestBlock, estBand);
      this.wpIndex = 0;
      this.walkerX = spiderX;
      this.walkerY = spiderY;
      this.walkerHeading = 0;
      this.pauseRemaining = 0;
      this.active = this.waypoints.length > 0;
    }

    stop() {
      this.active = false;
    }

    handleLayoutChange() {
      if (!this.active) {
        this.measureBlocks();
        return;
      }
      const cur = this.waypoints[this.wpIndex];
      const bi = cur ? cur.blockIndex : 0;
      const band = cur ? cur.bandIndex : 0;
      this.measureBlocks();
      this.buildWaypoints(Math.min(bi, Math.max(0, this.blocks.length - 1)), band);
      this.wpIndex = 0;
    }

    update(dt, speedSetting) {
      if (!this.active) return null;
      if (this.wpIndex >= this.waypoints.length) {
        this.active = false;
        return null;
      }
      this.breathTime += dt;
      if (this.pauseRemaining > 0) {
        this.pauseRemaining -= dt;
        return { x: this.walkerX, y: this.walkerY };
      }

      const wp = this.waypoints[this.wpIndex];
      const dx = wp.x - this.walkerX;
      const dy = wp.y - this.walkerY;
      const dist = Math.hypot(dx, dy);
      if (dist < 14) {
        if (wp.pauseAfter > 0) this.pauseRemaining = wp.pauseAfter;
        this.wpIndex += 1;
        if (this.wpIndex >= this.waypoints.length) {
          this.active = false;
          return null;
        }
        return { x: this.walkerX, y: this.walkerY };
      }

      const desiredHeading = Math.atan2(dy, dx);
      const turnRate = 4 * (1 + 140 / Math.max(dist, 20));
      const angleDiff = shortestAngleDiff(this.walkerHeading, desiredHeading);
      this.walkerHeading += angleDiff * Math.min(1, turnRate * dt);

      const basePace = 240 + 280 * clamp(speedSetting, 0, 1);
      const breath = 1 + 0.08 * Math.sin(this.breathTime * 1.4);
      const turnSlow = clamp(1 - (Math.abs(angleDiff) / Math.PI) * 0.55, 0.4, 1);
      const arriveSlow = clamp(dist / 60, 0.45, 1);
      const returnMult = wp.isReturn ? 1.3 : 1;

      const pace = basePace * breath * turnSlow * arriveSlow * returnMult;
      const step = Math.min(dist, pace * dt);
      const wobble = Math.sin(this.breathTime * 5.2) * 14 * dt;
      const fx = Math.cos(this.walkerHeading);
      const fy = Math.sin(this.walkerHeading);
      this.walkerX += fx * step - fy * wobble;
      this.walkerY += fy * step + fx * wobble;
      return { x: this.walkerX, y: this.walkerY };
    }
  }

  // ---- Boot on Website ----
  function bootSpider() {
    const mainEl = document.getElementById('main-content');
    const contentEl = document.getElementById('content');
    const canvas = document.getElementById('spider-canvas');
    const popHost = document.getElementById('spider-pop-host');
    if (!mainEl || !contentEl || !canvas || !popHost) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (typeof window.renderMathInElement === 'function' && !contentEl.querySelector('.katex')) {
      window.renderMathInElement(contentEl, {
        delimiters: [
          { left: '$$', right: '$$', display: true },
          { left: '$', right: '$', display: false },
          { left: '\\(', right: '\\)', display: false },
          { left: '\\[', right: '\\]', display: true },
        ],
        throwOnError: false,
      });
    }

    wrapWordsInContainer(contentEl);

    const computedLh = parseFloat(getComputedStyle(contentEl).lineHeight) || 26;
    const lineHeight = clamp(computedLh, 20, 32);

    let dpr = window.devicePixelRatio || 1;
    let vpW = canvas.clientWidth || window.innerWidth;
    let vpH = canvas.clientHeight || window.innerHeight;
    let scrollX = window.scrollX;
    let scrollY = window.scrollY;
    let scrollExact = scrollY;
    let maxScrollY = Math.max(0, document.documentElement.scrollHeight - vpH);
    let ignoreScroll = 0;

    function syncLayout(remeasureWords) {
      dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      vpW = rect.width || window.innerWidth;
      vpH = rect.height || window.innerHeight;
      scrollX = window.scrollX;
      scrollY = window.scrollY;
      scrollExact = scrollY;
      maxScrollY = Math.max(0, document.documentElement.scrollHeight - vpH);

      const targetW = Math.max(1, Math.round(vpW * dpr));
      const targetH = Math.max(1, Math.round(vpH * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      marks.scrollX = scrollX;
      marks.scrollY = scrollY;
      if (remeasureWords) {
        marks.measureAll();
        autoCrawl.handleLayoutChange();
      }
    }

    const marks = new MarkEngine(contentEl, popHost);
    const autoCrawl = new AutoCrawl(contentEl, lineHeight);

    const initialMainRect = mainEl.getBoundingClientRect();
    const spawnX = initialMainRect.left + initialMainRect.width * 0.5 + window.scrollX;
    const spawnY = window.scrollY + window.innerHeight * 0.38;
    const spider = new Spider(spawnX, spawnY, lineHeight, 2026);

    syncLayout(false);

    // State
    let paused = false;
    let hasPointer = false;
    let pointerOverMain = false;
    let cursorClientX = 0;
    let cursorClientY = 0;
    let lastRealClientX = 0;
    let lastRealClientY = 0;
    let lastProgrammaticScrollAt = 0;
    let wheelHoldUntil = 0;
    let cameraVel = 0;
    let showFps = false;
    let fpsFrames = 0;
    let fpsAccum = 0;

    // Minimal unobtrusive HUD
    const hud = document.getElementById('spider-hud');
    const btnPause = document.getElementById('sp-btn-pause');
    const btnAuto = document.getElementById('sp-btn-auto');
    const btnClear = document.getElementById('sp-btn-clear');
    const fpsEl = document.getElementById('spider-fps');

    function syncHud() {
      if (btnPause) {
        btnPause.textContent = paused ? 'resume [space]' : 'pause [space]';
        btnPause.classList.toggle('is-active', paused);
      }
      if (btnAuto) {
        btnAuto.textContent = autoCrawl.active ? 'auto: on [a]' : 'auto [a]';
        btnAuto.classList.toggle('is-active', autoCrawl.active);
      }
      if (hud) {
        hud.style.opacity = '1';
      }
    }
    syncHud();

    function setPaused(next) {
      paused = next;
      syncHud();
    }

    function setAutoCrawl(next) {
      if (next === autoCrawl.active) return;
      if (next) {
        if (paused) paused = false;
        cameraVel = 0;
        autoCrawl.start(spider.x, spider.y);
      } else {
        autoCrawl.stop();
        cameraVel = 0;
      }
      syncHud();
    }

    btnPause?.addEventListener('click', () => setPaused(!paused));
    btnAuto?.addEventListener('click', () => setAutoCrawl(!autoCrawl.active));
    btnClear?.addEventListener('click', () => marks.clearMarks(spider.x, spider.y));

    window.addEventListener('scroll', () => {
      if (ignoreScroll > 0) {
        ignoreScroll -= 1;
        return;
      }
      scrollX = window.scrollX;
      scrollY = window.scrollY;
      scrollExact = scrollY;
      marks.scrollX = scrollX;
      marks.scrollY = scrollY;
    }, { passive: true });

    window.addEventListener('wheel', () => {
      wheelHoldUntil = performance.now() + 450;
    }, { passive: true });

    window.addEventListener('pointermove', (e) => {
      const sidebarOpenArea = window.innerWidth >= 1024 ? 288 : 0;
      const inside = e.clientX >= sidebarOpenArea && e.clientX <= vpW && e.clientY >= 0 && e.clientY <= vpH;

      hasPointer = true;
      cursorClientX = e.clientX;
      cursorClientY = e.clientY;
      pointerOverMain = inside;

      if (autoCrawl.active && inside) {
        const moved = Math.hypot(e.clientX - lastRealClientX, e.clientY - lastRealClientY);
        const recentScroll = performance.now() - lastProgrammaticScrollAt < 80;
        if (moved > 2 && !(recentScroll && moved < 0.5)) {
          setAutoCrawl(false);
        }
      }

      lastRealClientX = e.clientX;
      lastRealClientY = e.clientY;
    }, { passive: true });

    document.addEventListener('mouseleave', () => {
      pointerOverMain = false;
    });

    window.addEventListener('resize', () => syncLayout(true));
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => syncLayout(true));
    }
    const ro = new ResizeObserver(() => syncLayout(true));
    ro.observe(contentEl);
    ro.observe(canvas);

    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setPaused(!paused);
      } else if (e.code === 'KeyA') {
        e.preventDefault();
        setAutoCrawl(!autoCrawl.active);
      } else if (e.code === 'KeyX') {
        e.preventDefault();
        marks.clearMarks(spider.x, spider.y);
      } else if (e.code === 'KeyF') {
        e.preventDefault();
        showFps = !showFps;
        if (fpsEl) fpsEl.style.display = showFps ? 'block' : 'none';
      }
    });

    function writeScrollY(nextExact) {
      const clamped = clamp(nextExact, 0, maxScrollY);
      scrollExact = clamped;
      const quantized = Math.round(clamped * dpr) / dpr;
      if (Math.abs(quantized - scrollY) >= 0.5 / dpr) {
        scrollY = quantized;
        marks.scrollY = scrollY;
        ignoreScroll += 1;
        window.scrollTo({ top: quantized, behavior: 'instant' });
        lastProgrammaticScrollAt = performance.now();
      }
    }

    let lastTime = performance.now();
    function loop(now) {
      const rawDtMs = Math.min(now - lastTime, 50);
      lastTime = now;
      const dt = rawDtMs / 1000;

      if (showFps && fpsEl) {
        fpsFrames += 1;
        fpsAccum += rawDtMs;
        if (fpsAccum >= 300) {
          const fps = Math.round((fpsFrames * 1000) / fpsAccum);
          const ms = (fpsAccum / fpsFrames).toFixed(1);
          fpsEl.textContent = fps + ' fps · ' + ms + ' ms';
          fpsFrames = 0;
          fpsAccum = 0;
        }
      }

      let target = null;
      if (!paused) {
        if (autoCrawl.active) {
          target = autoCrawl.update(dt, spider.speedSetting);
          if (!autoCrawl.active) syncHud();
        } else if (hasPointer && pointerOverMain) {
          const minX = window.innerWidth >= 1024 ? 294 : 6;
          const vx = clamp(cursorClientX, minX, Math.max(minX, vpW - 6));
          const vy = clamp(cursorClientY, 6, Math.max(6, vpH - 6));
          target = { x: vx + scrollX, y: vy + scrollY };
        }
      }

      spider.update(dt, target);
      marks.update(rawDtMs, spider.x, spider.y, spider.maxObservedSpeed, lineHeight * 0.75);

      // Edge & camera scrolling
      const spiderVpY = spider.y - scrollY;
      if (!paused && now >= wheelHoldUntil) {
        if (autoCrawl.active) {
          const center = vpH * 0.45;
          const dead = vpH * 0.1;
          let desired = 0;
          if (spiderVpY < center - dead) {
            desired = clamp((spiderVpY - (center - dead)) * 2.5, -420, 0);
          } else if (spiderVpY > center + dead) {
            desired = clamp((spiderVpY - (center + dead)) * 2.5, 0, 420);
          }
          cameraVel += (desired - cameraVel) * (1 - Math.exp(-dt / 0.25));
          if (Math.abs(cameraVel) > 0.5) {
            writeScrollY(scrollExact + cameraVel * dt);
          }
        } else if (pointerOverMain) {
          const zone = vpH * 0.15;
          let sv = 0;
          if (spiderVpY < zone && spider.vy < -5) {
            sv = -600 * Math.pow(clamp((zone - spiderVpY) / zone, 0, 1), 1.5);
          } else if (spiderVpY > vpH - zone && spider.vy > 5) {
            sv = 600 * Math.pow(clamp((spiderVpY - (vpH - zone)) / zone, 0, 1), 1.5);
          }
          if (sv !== 0) writeScrollY(scrollExact + sv * dt);
        }
      }

      const currentDpr = window.devicePixelRatio || 1;
      if (currentDpr !== dpr) {
        syncLayout(true);
      }

      const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      spider.draw(ctx, scrollX, scrollY, isDark);

      requestAnimationFrame(loop);
    }

    requestAnimationFrame(loop);
  }

  const hasKatex = Boolean(document.querySelector('script[src*="auto-render"]'));
  if (document.readyState === 'complete') {
    bootSpider();
  } else if (hasKatex) {
    window.addEventListener('load', bootSpider, { once: true });
  } else if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootSpider, { once: true });
  } else {
    bootSpider();
  }
})();
