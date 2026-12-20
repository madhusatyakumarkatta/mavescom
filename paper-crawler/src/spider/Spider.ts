export interface Vec2 {
  x: number;
  y: number;
}

interface LegSpec {
  side: 'L' | 'R';
  index: 1 | 2 | 3 | 4;
  group: 0 | 1;
  hipF: number;
  hipS: number;
  restF: number;
  restS: number;
  poleAngle: number; // radians relative to heading
}

interface LegState {
  spec: LegSpec;
  foot: Vec2;
  knee: Vec2;
  hip: Vec2;
  stepping: boolean;
  stepStart: Vec2;
  stepJitter: Vec2;
  stepElapsed: number;
  stepDuration: number;
  liftProgress: number; // 0..1 when stepping, 0 otherwise
}

const RIGHT_LEGS: Array<{
  index: 1 | 2 | 3 | 4;
  hipF: number;
  hipS: number;
  restF: number;
  restS: number;
  poleDeg: number;
}> = [
  { index: 1, hipF: 0.12, hipS: 0.13, restF: 0.6, restS: 0.72, poleDeg: 18 },
  { index: 2, hipF: 0.05, hipS: 0.17, restF: 0.2, restS: 0.98, poleDeg: 58 },
  { index: 3, hipF: -0.03, hipS: 0.17, restF: -0.2, restS: 0.98, poleDeg: 124 },
  { index: 4, hipF: -0.1, hipS: 0.13, restF: -0.56, restS: 0.76, poleDeg: 166 },
];

// Tetrapod groups:
// Group 0: L1, L3, R2, R4
// Group 1: L2, L4, R1, R3
const LEG_SPECS: LegSpec[] = [
  ...RIGHT_LEGS.map((l) => ({
    side: 'L' as const,
    index: l.index,
    group: (l.index === 1 || l.index === 3 ? 0 : 1) as 0 | 1,
    hipF: l.hipF,
    hipS: -l.hipS,
    restF: l.restF,
    restS: -l.restS,
    poleAngle: (-l.poleDeg * Math.PI) / 180,
  })),
  ...RIGHT_LEGS.map((l) => ({
    side: 'R' as const,
    index: l.index,
    group: (l.index === 2 || l.index === 4 ? 0 : 1) as 0 | 1,
    hipF: l.hipF,
    hipS: l.hipS,
    restF: l.restF,
    restS: l.restS,
    poleAngle: (l.poleDeg * Math.PI) / 180,
  })),
];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function shortestAngleDiff(from: number, to: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

export class Spider {
  x: number;
  y: number;
  vx = 0;
  vy = 0;
  heading = -Math.PI / 2; // facing up the page
  speedSetting = 0.6;

  private lineHeight: number;
  private L: number;
  private R: number;
  private thigh: number;
  private shin: number;
  private fullLength: number;

  private smoothTarget: Vec2 | null = null;
  private silkAnchorX: number;
  private legs: LegState[];
  private lastGroup: 0 | 1 = 0;
  private activeGroup: 0 | 1 | null = null;
  private stoppedElapsed = 999;
  private wasMoving = false;
  private rng: () => number;

  maxObservedSpeed = 0;

  constructor(startX: number, startY: number, lineHeight: number, seed = 1337) {
    this.x = startX;
    this.y = startY;
    this.silkAnchorX = startX;
    this.lineHeight = lineHeight;
    this.L = lineHeight * 0.85;
    this.R = 3.5 * this.L;
    this.thigh = 0.7 * this.R;
    this.shin = 0.66 * this.R;
    this.fullLength = this.thigh + this.shin;
    this.rng = mulberry32(seed);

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
        stepStart: { ...foot },
        stepJitter: { x: 0, y: 0 },
        stepElapsed: 0,
        stepDuration: 0.1,
        liftProgress: 0,
      };
    });
  }

  setLineHeight(lineHeight: number): void {
    if (Math.abs(lineHeight - this.lineHeight) < 0.01) return;
    this.lineHeight = lineHeight;
    this.L = lineHeight * 0.85;
    this.R = 3.5 * this.L;
    this.thigh = 0.7 * this.R;
    this.shin = 0.66 * this.R;
    this.fullLength = this.thigh + this.shin;
  }

  resetPosition(x: number, y: number): void {
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.heading = -Math.PI / 2;
    this.silkAnchorX = x;
    this.smoothTarget = null;
    this.activeGroup = null;
    this.stoppedElapsed = 999;
    this.wasMoving = false;
    for (const leg of this.legs) {
      leg.hip = this.localToWorld(leg.spec.hipF * this.L, leg.spec.hipS * this.L);
      leg.foot = this.localToWorld(leg.spec.restF * this.R, leg.spec.restS * this.R);
      leg.knee = this.solveIK(leg.hip, leg.foot, leg.spec.poleAngle);
      leg.stepping = false;
      leg.liftProgress = 0;
    }
  }

  private localToWorld(forward: number, side: number): Vec2 {
    const fx = Math.cos(this.heading);
    const fy = Math.sin(this.heading);
    const rx = -fy;
    const ry = fx;
    return {
      x: this.x + forward * fx + side * rx,
      y: this.y + forward * fy + side * ry,
    };
  }

  private solveIK(hip: Vec2, foot: Vec2, poleAngle: number): Vec2 {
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

  private computeStepTarget(
    leg: LegState,
    hip: Vec2,
    durationEst: number,
    jitter: Vec2
  ): Vec2 {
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

  update(dt: number, target: Vec2 | null): void {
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
      const maxSubDt = 1 / 120;
      const steps = Math.max(1, Math.ceil(dt / maxSubDt));
      const subDt = dt / steps;

      for (let i = 0; i < steps; i++) {
        const ax =
          omega * omega * (this.smoothTarget.x - this.x) - 2 * omega * this.vx;
        const ay =
          omega * omega * (this.smoothTarget.y - this.y) - 2 * omega * this.vy;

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

      const distToTarget = Math.hypot(
        this.smoothTarget.x - this.x,
        this.smoothTarget.y - this.y
      );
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
      const vMag = Math.hypot(this.vx, this.vy);
      if (vMag < 4) {
        this.vx = 0;
        this.vy = 0;
      }
      this.x += this.vx * dt;
      this.y += this.vy * dt;
    }

    const speedMag = Math.hypot(this.vx, this.vy);
    if (speedMag > this.maxObservedSpeed) {
      this.maxObservedSpeed = speedMag;
    }

    // Heading turns toward velocity direction
    if (speedMag > 25) {
      const targetHeading = Math.atan2(this.vy, this.vx);
      const turnRate = lerp(5, 13, clamp(speedMag / 420, 0, 1));
      const diff = shortestAngleDiff(this.heading, targetHeading);
      this.heading += diff * (1 - Math.exp(-turnRate * dt));
    }

    // Stopped timer for tidy-up step
    if (speedMag > 12) {
      this.wasMoving = true;
      this.stoppedElapsed = 0;
    } else if (this.wasMoving) {
      this.stoppedElapsed += dt;
    }

    // Silk anchor follows body x with 0.3 s lag
    const silkAlpha = 1 - Math.exp(-dt / 0.3);
    this.silkAnchorX += (this.x - this.silkAnchorX) * silkAlpha;

    // Update hips
    for (const leg of this.legs) {
      leg.hip = this.localToWorld(leg.spec.hipF * this.L, leg.spec.hipS * this.L);
    }

    const baseStepDur = lerp(
      0.17,
      0.062,
      Math.pow(clamp(speedMag / 800, 0, 1), 0.7)
    );

    // Advance stepping legs
    for (const leg of this.legs) {
      if (!leg.stepping) continue;
      leg.stepElapsed += dt;
      const t = clamp(leg.stepElapsed / leg.stepDuration, 0, 1);
      const targetPos = this.computeStepTarget(
        leg,
        leg.hip,
        leg.stepDuration,
        leg.stepJitter
      );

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

        leg.foot = {
          x: bx + (ox / od) * arc,
          y: by + (oy / od) * arc - lift,
        };
        leg.liftProgress = Math.sin(Math.PI * t);
      }
    }

    if (this.activeGroup !== null) {
      const stillStepping = this.legs.some(
        (l) => l.spec.group === this.activeGroup && l.stepping
      );
      if (!stillStepping) {
        this.lastGroup = this.activeGroup;
        this.activeGroup = null;
      }
    }

    // Emergency step for over-extended planted feet
    for (const leg of this.legs) {
      if (leg.stepping) continue;
      const d = Math.hypot(leg.foot.x - leg.hip.x, leg.foot.y - leg.hip.y);
      if (d > 0.985 * this.fullLength) {
        this.beginLegStep(leg, baseStepDur);
      }
    }

    // Gait initiation when no group is stepping
    const threshold =
      speedMag <= 12 && this.wasMoving && this.stoppedElapsed < 0.9
        ? 0.1 * this.R
        : 0.3 * this.R;

    if (this.activeGroup === null) {
      const needs: [number, number] = [0, 0];
      const legNeeds = this.legs.map((leg) => {
        const tgt = this.computeStepTarget(leg, leg.hip, baseStepDur, {
          x: 0,
          y: 0,
        });
        const dist = Math.hypot(leg.foot.x - tgt.x, leg.foot.y - tgt.y);
        const n = dist / threshold;
        if (n > needs[leg.spec.group]) {
          needs[leg.spec.group] = n;
        }
        return n;
      });

      const otherGroup: 0 | 1 = this.lastGroup === 0 ? 1 : 0;
      let chosenGroup: 0 | 1 | null = null;
      if (needs[otherGroup] >= 1.0) {
        chosenGroup = otherGroup;
      } else if (needs[this.lastGroup] >= 1.15) {
        chosenGroup = this.lastGroup;
      }

      if (chosenGroup !== null) {
        let anyStarted = false;
        this.legs.forEach((leg, idx) => {
          if (leg.spec.group === chosenGroup && !leg.stepping && legNeeds[idx] >= 0.3) {
            this.beginLegStep(leg, baseStepDur);
            anyStarted = true;
          }
        });
        if (anyStarted) {
          this.activeGroup = chosenGroup;
        }
      }
    }

    // Solve 2-bone IK for all legs
    for (const leg of this.legs) {
      leg.knee = this.solveIK(leg.hip, leg.foot, leg.spec.poleAngle);
    }
  }

  private beginLegStep(leg: LegState, baseStepDur: number): void {
    leg.stepping = true;
    leg.stepElapsed = 0;
    leg.stepDuration = baseStepDur * lerp(0.9, 1.1, this.rng());
    leg.stepStart = { x: leg.foot.x, y: leg.foot.y };
    const angle = this.rng() * Math.PI * 2;
    const rad = this.rng() * 0.05 * this.R;
    leg.stepJitter = {
      x: Math.cos(angle) * rad,
      y: Math.sin(angle) * rad,
    };
    leg.liftProgress = 0;
  }

  draw(
    ctx: CanvasRenderingContext2D,
    viewportOffsetX: number,
    viewportOffsetY: number,
    viewportTopInPage: number
  ): void {
    ctx.save();
    ctx.translate(viewportOffsetX, viewportOffsetY);

    const abdCenter = this.localToWorld(-0.86 * this.L, 0);
    const headCenter = this.localToWorld(0.16 * this.L, 0);

    // 1. Silk thread from top edge of viewport down to abdomen
    const silkTopY = viewportTopInPage;
    const midX = lerp(this.silkAnchorX, abdCenter.x, 0.5);
    const midY = lerp(silkTopY, abdCenter.y, 0.6);
    ctx.beginPath();
    ctx.moveTo(this.silkAnchorX, silkTopY);
    ctx.quadraticCurveTo(midX, midY, abdCenter.x, abdCenter.y);
    ctx.strokeStyle = 'rgba(24, 22, 20, 0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // 2. Web lines: body center to each knee + neighboring knees on each side
    ctx.beginPath();
    for (const leg of this.legs) {
      ctx.moveTo(this.x, this.y);
      ctx.lineTo(leg.knee.x, leg.knee.y);
    }
    // Left knees 0..3, Right knees 4..7
    for (let i = 0; i < 3; i++) {
      ctx.moveTo(this.legs[i].knee.x, this.legs[i].knee.y);
      ctx.lineTo(this.legs[i + 1].knee.x, this.legs[i + 1].knee.y);
    }
    for (let i = 4; i < 7; i++) {
      ctx.moveTo(this.legs[i].knee.x, this.legs[i].knee.y);
      ctx.lineTo(this.legs[i + 1].knee.x, this.legs[i + 1].knee.y);
    }
    ctx.strokeStyle = 'rgba(32, 178, 170, 0.36)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // 3. Legs: hip -> knee -> foot
    ctx.beginPath();
    for (const leg of this.legs) {
      ctx.moveTo(leg.hip.x, leg.hip.y);
      ctx.lineTo(leg.knee.x, leg.knee.y);
      ctx.lineTo(leg.foot.x, leg.foot.y);
    }
    ctx.strokeStyle = '#5b5b5b';
    ctx.lineWidth = 1.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    // 4. Joint dots at each knee and foot
    ctx.fillStyle = '#606060';
    for (const leg of this.legs) {
      ctx.beginPath();
      ctx.arc(leg.knee.x, leg.knee.y, 2, 0, Math.PI * 2);
      ctx.fill();

      const footRadius = 2 + 0.6 * leg.liftProgress;
      ctx.beginPath();
      ctx.arc(leg.foot.x, leg.foot.y, footRadius, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5. Pedipalps: two tiny feelers in front of the head
    ctx.beginPath();
    for (const sign of [-1, 1]) {
      const p0 = this.localToWorld(0.4 * this.L, sign * 0.08 * this.L);
      const p1 = this.localToWorld(0.56 * this.L, sign * 0.15 * this.L);
      const p2 = this.localToWorld(0.68 * this.L, sign * 0.12 * this.L);
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
    }
    ctx.strokeStyle = '#1c1c1c';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    // 6. Abdomen: ellipse at -0.86 L, radii 0.95 L x 0.40 L
    ctx.save();
    ctx.translate(abdCenter.x, abdCenter.y);
    ctx.rotate(this.heading);
    const abdRx = 0.95 * this.L;
    const abdRy = 0.4 * this.L;
    ctx.beginPath();
    ctx.ellipse(0, 0, abdRx, abdRy, 0, 0, Math.PI * 2);
    const abdGrad = ctx.createLinearGradient(0, -abdRy, 0, abdRy);
    abdGrad.addColorStop(0, '#2a2a2c');
    abdGrad.addColorStop(0.5, '#0e0e0f');
    abdGrad.addColorStop(1, '#050505');
    ctx.fillStyle = abdGrad;
    ctx.fill();

    // 8. Glossy highlight clipped to abdomen, fixed toward screen's top-left
    ctx.clip();
    ctx.rotate(-this.heading); // undo body rotation so top-left stays screen top-left
    const hlX = -0.32 * this.L;
    const hlY = -0.22 * this.L;
    const hlR = 0.85 * this.L;
    const hlGrad = ctx.createRadialGradient(hlX, hlY, 0, hlX, hlY, hlR);
    hlGrad.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
    hlGrad.addColorStop(0.35, 'rgba(255, 255, 255, 0.12)');
    hlGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = hlGrad;
    ctx.beginPath();
    ctx.arc(hlX, hlY, hlR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 7. Head: ellipse at +0.16 L, radii 0.30 L x 0.26 L
    ctx.save();
    ctx.translate(headCenter.x, headCenter.y);
    ctx.rotate(this.heading);
    ctx.beginPath();
    ctx.ellipse(0, 0, 0.3 * this.L, 0.26 * this.L, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#141415';
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }
}
