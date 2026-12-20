import { MarkEngine } from '../marks/MarkEngine';
import { Spider, type Vec2 } from '../spider/Spider';
import { AutoCrawl } from './AutoCrawl';

export interface StageCallbacks {
  onPausedChange?: (paused: boolean) => void;
  onAutoCrawlChange?: (active: boolean) => void;
  onFpsUpdate?: (fps: number, msPerFrame: number) => void;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export class Stage {
  private viewportEl: HTMLElement;
  private sheetEl: HTMLElement;
  private canvasEl: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private popHostEl: HTMLElement;
  private callbacks: StageCallbacks;

  private spider: Spider;
  private marks: MarkEngine;
  private autoCrawl: AutoCrawl;

  // Layout metrics (never read in rAF loop)
  private vpLeft = 0;
  private vpTop = 0;
  private vpW = 800;
  private vpH = 600;
  private sheetOffsetX = 0; // relative to viewportEl left
  private sheetOffsetY = 0; // relative to viewportEl top (at scrollTop = 0)
  private sheetW = 720;
  private maxScrollTop = 0;
  private lineHeight = 29;
  private dpr = 1;

  // Tracked scroll state
  private scrollTop = 0;
  private scrollExact = 0;
  private ignoreScrollEvents = 0;
  private wheelHoldUntil = 0;
  private cameraVel = 0;

  // Input / mode state
  private paused = false;
  private cursorClientX = 0;
  private cursorClientY = 0;
  private hasPointer = false;
  private cursorOverPaper = false;
  private lastRealClientX = 0;
  private lastRealClientY = 0;
  private lastScrollMoveAt = 0;
  private timescale = 1;

  private rafId = 0;
  private lastFrameTime = 0;
  private fpsFrames = 0;
  private fpsAccum = 0;
  private ro: ResizeObserver;
  private disposed = false;

  constructor(options: {
    viewportEl: HTMLElement;
    sheetEl: HTMLElement;
    canvasEl: HTMLCanvasElement;
    popHostEl: HTMLElement;
    arxivId: string;
    title: string;
    speed: number;
    density: number;
    timescale?: number;
    callbacks?: StageCallbacks;
  }) {
    this.viewportEl = options.viewportEl;
    this.sheetEl = options.sheetEl;
    this.canvasEl = options.canvasEl;
    const ctx = this.canvasEl.getContext('2d');
    if (!ctx) throw new Error('Could not initialize 2D canvas context');
    this.ctx = ctx;
    this.popHostEl = options.popHostEl;
    this.callbacks = options.callbacks ?? {};
    this.timescale = options.timescale && options.timescale > 0 ? options.timescale : 1;

    this.scrollTop = this.viewportEl.scrollTop;
    this.scrollExact = this.scrollTop;

    this.measureLayout(false);

    const spawnX = this.sheetW * 0.5;
    const spawnY = this.scrollTop + (this.vpH * 0.38 - this.sheetOffsetY);

    this.spider = new Spider(spawnX, spawnY, this.lineHeight, 2026);
    this.spider.speedSetting = options.speed;

    this.marks = new MarkEngine(
      this.sheetEl,
      this.popHostEl,
      options.arxivId,
      options.title
    );
    this.marks.density = options.density;
    this.syncMarkOffsets();

    this.autoCrawl = new AutoCrawl(this.sheetEl, this.lineHeight);
    this.marks.onReflow = (paraId, deltaY) => {
      this.maxScrollTop = Math.max(
        0,
        this.viewportEl.scrollHeight - this.viewportEl.clientHeight
      );
      this.autoCrawl.shiftAfterReflow(paraId, deltaY);
    };

    this.ro = new ResizeObserver(() => {
      if (this.disposed) return;
      this.measureLayout(true);
    });
    this.ro.observe(this.viewportEl);
    this.ro.observe(this.sheetEl);

    document.fonts?.ready.then(() => {
      if (this.disposed) return;
      this.measureLayout(true);
    });

    this.bindEvents();
    this.lastFrameTime = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private syncMarkOffsets(): void {
    this.marks.pageOffsetX = this.vpLeft + this.sheetOffsetX;
    this.marks.pageOffsetY = this.vpTop + this.sheetOffsetY;
    this.marks.scrollTop = this.scrollTop;
  }

  measureLayout(remeasureWords: boolean): void {
    const vpRect = this.viewportEl.getBoundingClientRect();
    const sheetRect = this.sheetEl.getBoundingClientRect();
    const computed = getComputedStyle(this.sheetEl);
    const lh = parseFloat(computed.lineHeight) || 29.16;

    this.dpr = window.devicePixelRatio || 1;
    this.vpLeft = vpRect.left;
    this.vpTop = vpRect.top;
    this.vpW = vpRect.width;
    this.vpH = vpRect.height;

    this.sheetOffsetX = sheetRect.left - vpRect.left;
    this.sheetOffsetY = sheetRect.top - vpRect.top + this.scrollTop;
    this.sheetW = sheetRect.width;
    this.maxScrollTop = Math.max(
      0,
      this.viewportEl.scrollHeight - this.viewportEl.clientHeight
    );
    this.lineHeight = lh;

    this.canvasEl.style.left = `${this.vpLeft}px`;
    this.canvasEl.style.top = `${this.vpTop}px`;
    this.canvasEl.style.width = `${this.vpW}px`;
    this.canvasEl.style.height = `${this.vpH}px`;
    this.canvasEl.width = Math.max(1, Math.round(this.vpW * this.dpr));
    this.canvasEl.height = Math.max(1, Math.round(this.vpH * this.dpr));
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    this.spider?.setLineHeight(lh);
    this.autoCrawl?.setLineHeight(lh);
    if (remeasureWords) {
      this.marks?.measureAll();
      this.autoCrawl?.handleLayoutChange();
    }
    this.syncMarkOffsets();
  }

  private onScroll = (): void => {
    if (this.ignoreScrollEvents > 0) {
      this.ignoreScrollEvents -= 1;
      return;
    }
    this.scrollTop = this.viewportEl.scrollTop;
    this.scrollExact = this.scrollTop;
    this.syncMarkOffsets();
  };

  private onWheel = (): void => {
    this.wheelHoldUntil = performance.now() + 450;
  };

  private onPointerMove = (e: PointerEvent): void => {
    const inside =
      e.clientX >= this.vpLeft &&
      e.clientX <= this.vpLeft + this.vpW &&
      e.clientY >= this.vpTop &&
      e.clientY <= this.vpTop + this.vpH;

    this.hasPointer = true;
    this.cursorClientX = e.clientX;
    this.cursorClientY = e.clientY;
    this.cursorOverPaper = inside;

    if (this.autoCrawl.active && inside) {
      const moved = Math.hypot(
        e.clientX - this.lastRealClientX,
        e.clientY - this.lastRealClientY
      );
      const recentScroll = performance.now() - this.lastScrollMoveAt < 80;
      if (moved > 2 && !(recentScroll && moved < 0.5)) {
        this.setAutoCrawl(false);
      }
    }

    this.lastRealClientX = e.clientX;
    this.lastRealClientY = e.clientY;
  };

  private onPointerLeave = (): void => {
    this.cursorOverPaper = false;
  };

  private onWindowResize = (): void => {
    this.measureLayout(true);
  };

  private bindEvents(): void {
    this.viewportEl.addEventListener('scroll', this.onScroll, { passive: true });
    this.viewportEl.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('pointermove', this.onPointerMove, { passive: true });
    this.viewportEl.addEventListener('pointerleave', this.onPointerLeave);
    window.addEventListener('resize', this.onWindowResize);
  }

  private unbindEvents(): void {
    this.viewportEl.removeEventListener('scroll', this.onScroll);
    this.viewportEl.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('pointermove', this.onPointerMove);
    this.viewportEl.removeEventListener('pointerleave', this.onPointerLeave);
    window.removeEventListener('resize', this.onWindowResize);
  }

  setSpeed(speed: number): void {
    this.spider.speedSetting = speed;
  }

  setDensity(density: number): void {
    this.marks.density = density;
  }

  clearMarks(): void {
    this.marks.clearMarks(this.spider.x, this.spider.y);
  }

  setPaused(next: boolean): void {
    if (this.paused === next) return;
    this.paused = next;
    this.callbacks.onPausedChange?.(this.paused);
  }

  togglePaused(): void {
    this.setPaused(!this.paused);
  }

  setAutoCrawl(next: boolean): void {
    if (next === this.autoCrawl.active) return;
    if (next) {
      if (this.paused) {
        this.setPaused(false);
      }
      this.cameraVel = 0;
      this.autoCrawl.start(this.spider.x, this.spider.y);
      this.callbacks.onAutoCrawlChange?.(this.autoCrawl.active);
    } else {
      this.autoCrawl.stop();
      this.cameraVel = 0;
      this.callbacks.onAutoCrawlChange?.(false);
    }
  }

  toggleAutoCrawl(): void {
    this.setAutoCrawl(!this.autoCrawl.active);
  }

  private writeScrollTop(nextExact: number): void {
    const clamped = clamp(nextExact, 0, this.maxScrollTop);
    this.scrollExact = clamped;
    const quantized = Math.round(clamped * this.dpr) / this.dpr;
    if (Math.abs(quantized - this.scrollTop) >= 0.5 / this.dpr) {
      this.scrollTop = quantized;
      this.ignoreScrollEvents += 1;
      this.viewportEl.scrollTop = quantized;
      this.lastScrollMoveAt = performance.now();
      this.syncMarkOffsets();
    }
  }

  private loop = (now: number): void => {
    if (this.disposed) return;

    const rawDtMs = Math.min(now - this.lastFrameTime, 50);
    this.lastFrameTime = now;

    // FPS tracking
    this.fpsFrames += 1;
    this.fpsAccum += rawDtMs;
    if (this.fpsAccum >= 300) {
      const fps = Math.round((this.fpsFrames * 1000) / this.fpsAccum);
      const ms = Math.round((this.fpsAccum / this.fpsFrames) * 10) / 10;
      this.callbacks.onFpsUpdate?.(fps, ms);
      this.fpsFrames = 0;
      this.fpsAccum = 0;
    }

    const dt = (rawDtMs / 1000) * this.timescale;

    // 1. Input -> target in page coordinates
    let target: Vec2 | null = null;
    if (!this.paused) {
      if (this.autoCrawl.active) {
        target = this.autoCrawl.update(dt, this.spider.speedSetting);
        if (!this.autoCrawl.active) {
          this.callbacks.onAutoCrawlChange?.(false);
        }
      } else if (this.hasPointer && this.cursorOverPaper) {
        const vpX = clamp(this.cursorClientX - this.vpLeft, 6, Math.max(6, this.vpW - 6));
        const vpY = clamp(this.cursorClientY - this.vpTop, 6, Math.max(6, this.vpH - 6));
        target = {
          x: vpX - this.sheetOffsetX,
          y: vpY - this.sheetOffsetY + this.scrollTop,
        };
      }
    }

    // 2. Spider update
    this.spider.update(dt, target);

    // 3. Marks update
    this.marks.update(
      rawDtMs * this.timescale,
      this.spider.x,
      this.spider.y,
      this.spider.maxObservedSpeed,
      this.lineHeight
    );

    // 4. Scrolling
    const spiderVpY = this.sheetOffsetY + this.spider.y - this.scrollTop;
    if (!this.paused && now >= this.wheelHoldUntil) {
      if (this.autoCrawl.active) {
        const center = this.vpH * 0.45;
        const deadBand = this.vpH * 0.1;
        let desiredVel = 0;
        if (spiderVpY < center - deadBand) {
          const err = spiderVpY - (center - deadBand);
          desiredVel = clamp(err * 2.5, -420, 0);
        } else if (spiderVpY > center + deadBand) {
          const err = spiderVpY - (center + deadBand);
          desiredVel = clamp(err * 2.5, 0, 420);
        }
        const alpha = 1 - Math.exp(-dt / 0.25);
        this.cameraVel += (desiredVel - this.cameraVel) * alpha;
        if (Math.abs(this.cameraVel) > 0.5) {
          this.writeScrollTop(this.scrollExact + this.cameraVel * dt);
        }
      } else if (this.cursorOverPaper) {
        const zone = this.vpH * 0.15;
        let scrollVel = 0;
        if (spiderVpY < zone && this.spider.vy < -5) {
          const depth = clamp((zone - spiderVpY) / zone, 0, 1);
          scrollVel = -600 * Math.pow(depth, 1.5);
        } else if (spiderVpY > this.vpH - zone && this.spider.vy > 5) {
          const depth = clamp((spiderVpY - (this.vpH - zone)) / zone, 0, 1);
          scrollVel = 600 * Math.pow(depth, 1.5);
        }
        if (scrollVel !== 0) {
          this.writeScrollTop(this.scrollExact + scrollVel * dt);
        }
      }
    }

    // 5. Draw spider
    this.ctx.clearRect(0, 0, this.vpW, this.vpH);
    const vpOffsetX = this.sheetOffsetX;
    const vpOffsetY = this.sheetOffsetY - this.scrollTop;
    const viewportTopInPage = this.scrollTop - this.sheetOffsetY;
    this.spider.draw(this.ctx, vpOffsetX, vpOffsetY, viewportTopInPage);

    this.rafId = requestAnimationFrame(this.loop);
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.ro.disconnect();
    this.unbindEvents();
    this.ctx.clearRect(0, 0, this.vpW, this.vpH);
  }
}
