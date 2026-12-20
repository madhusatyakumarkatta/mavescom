import type { Vec2 } from '../spider/Spider';

interface CrawlBlock {
  paraId: number | null;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Waypoint {
  x: number;
  y: number;
  blockIndex: number;
  bandIndex: number;
  isReturn: boolean;
  pauseAfter: number; // seconds
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function shortestAngleDiff(from: number, to: number): number {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export class AutoCrawl {
  active = false;
  private sheetEl: HTMLElement;
  private lineHeight: number;
  private blocks: CrawlBlock[] = [];
  private waypoints: Waypoint[] = [];
  private wpIndex = 0;

  private walkerX = 0;
  private walkerY = 0;
  private walkerHeading = 0;
  private pauseRemaining = 0;
  private breathTime = 0;
  private rngState = 98765;

  constructor(sheetEl: HTMLElement, lineHeight: number) {
    this.sheetEl = sheetEl;
    this.lineHeight = lineHeight;
    this.measureBlocks();
  }

  private rand(): number {
    this.rngState = (this.rngState + 0x6d2b79f5) | 0;
    let t = Math.imul(this.rngState ^ (this.rngState >>> 15), 1 | this.rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  setLineHeight(lh: number): void {
    this.lineHeight = lh;
  }

  measureBlocks(): void {
    const sheetRect = this.sheetEl.getBoundingClientRect();
    const els = Array.from(
      this.sheetEl.querySelectorAll<HTMLElement>('[data-crawl-block]')
    );
    const nextBlocks: CrawlBlock[] = [];

    for (const el of els) {
      const kind = el.dataset.crawlBlock;
      const paraId = el.dataset.paraId !== undefined ? Number(el.dataset.paraId) : null;
      let targetEl: Element = el;
      if (kind === 'eq') {
        const mathEl = el.querySelector('math');
        if (mathEl) targetEl = mathEl;
      }
      const rect = targetEl.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4) continue;
      nextBlocks.push({
        paraId,
        x: rect.left - sheetRect.left,
        y: rect.top - sheetRect.top,
        w: rect.width,
        h: rect.height,
      });
    }

    this.blocks = nextBlocks;
  }

  private buildWaypoints(startBlockIdx: number, startBandIdx: number): void {
    this.waypoints = [];
    const lh = this.lineHeight;
    const bandStep = 2.8 * lh;

    for (let bi = startBlockIdx; bi < this.blocks.length; bi++) {
      const blk = this.blocks[bi];
      const bands: number[] = [];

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
        if (bands.length === 0) {
          bands.push(blk.y + blk.h * 0.5);
        }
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
          const y = bandY + drift;
          const isLastInSweep = s === segments;
          const pauseAfter =
            isLastInSweep && this.rand() < 0.15 ? lerp(0.15, 0.45, this.rand()) : 0;

          this.waypoints.push({
            x,
            y,
            blockIndex: bi,
            bandIndex: bIdx,
            isReturn: false,
            pauseAfter,
          });
        }

        // Swing back to the left a little lower through a loose midpoint if another band follows
        const hasNextBandInBlock = bIdx + 1 < bands.length;
        const nextBandY = hasNextBandInBlock
          ? bands[bIdx + 1]
          : bi + 1 < this.blocks.length
            ? this.blocks[bi + 1].y + Math.min(0.9 * lh, this.blocks[bi + 1].h * 0.3)
            : null;

        if (nextBandY !== null) {
          const nextLeft =
            hasNextBandInBlock
              ? blk.x + (0.01 + this.rand() * 0.06) * blk.w
              : this.blocks[bi + 1].x + (0.01 + this.rand() * 0.06) * this.blocks[bi + 1].w;

          const midX = lerp(xEnd, nextLeft, 0.5) + (this.rand() - 0.5) * 40;
          const midY = lerp(bandY, nextBandY, 0.5) + 0.35 * lh;
          this.waypoints.push({
            x: midX,
            y: midY,
            blockIndex: bi,
            bandIndex: bIdx,
            isReturn: true,
            pauseAfter: 0,
          });
        }
      }
    }
  }

  start(spiderX: number, spiderY: number): void {
    this.measureBlocks();
    if (this.blocks.length === 0) {
      this.active = false;
      return;
    }

    // Start at the block and band closest to / under the spider
    let bestBlock = 0;
    let bestDist = Infinity;
    for (let i = 0; i < this.blocks.length; i++) {
      const b = this.blocks[i];
      const cy = clamp(spiderY, b.y, b.y + b.h);
      const cx = clamp(spiderX, b.x, b.x + b.w);
      const d = Math.hypot(cx - spiderX, cy - spiderY);
      if (d < bestDist) {
        bestDist = d;
        bestBlock = i;
      }
    }

    const blk = this.blocks[bestBlock];
    const relY = Math.max(0, spiderY - blk.y);
    const estBand = Math.floor(relY / (2.8 * this.lineHeight));

    this.buildWaypoints(bestBlock, estBand);
    this.wpIndex = 0;
    this.walkerX = spiderX;
    this.walkerY = spiderY;
    this.walkerHeading = 0;
    this.pauseRemaining = 0;
    this.active = this.waypoints.length > 0;
  }

  stop(): void {
    this.active = false;
  }

  handleLayoutChange(): void {
    if (!this.active) {
      this.measureBlocks();
      return;
    }
    const curWp = this.waypoints[this.wpIndex];
    const blockIdx = curWp ? curWp.blockIndex : 0;
    const bandIdx = curWp ? curWp.bandIndex : 0;
    this.measureBlocks();
    const clampedBlock = Math.min(blockIdx, Math.max(0, this.blocks.length - 1));
    this.buildWaypoints(clampedBlock, bandIdx);
    this.wpIndex = 0;
  }

  shiftAfterReflow(paraId: number, deltaY: number): void {
    let shiftStartBlock = this.blocks.length;
    for (let i = 0; i < this.blocks.length; i++) {
      const b = this.blocks[i];
      if (b.paraId !== null && b.paraId > paraId) {
        shiftStartBlock = i;
        break;
      }
    }

    this.measureBlocks();
    if (!this.active) return;

    for (let i = this.wpIndex; i < this.waypoints.length; i++) {
      if (this.waypoints[i].blockIndex >= shiftStartBlock) {
        this.waypoints[i].y += deltaY;
      }
    }
    const cur = this.waypoints[this.wpIndex];
    if (cur && cur.blockIndex >= shiftStartBlock) {
      this.walkerY += deltaY;
    }
  }

  update(dt: number, speedSetting: number): Vec2 | null {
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
      if (wp.pauseAfter > 0) {
        this.pauseRemaining = wp.pauseAfter;
      }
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

    // Gentle wobble perpendicular to heading
    const wobble = Math.sin(this.breathTime * 5.2) * 14 * dt;
    const fx = Math.cos(this.walkerHeading);
    const fy = Math.sin(this.walkerHeading);

    this.walkerX += fx * step - fy * wobble;
    this.walkerY += fy * step + fx * wobble;

    return { x: this.walkerX, y: this.walkerY };
  }
}
