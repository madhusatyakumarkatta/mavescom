import { analyzeWords, fnv1a32, rand01, type WordAnalysis } from './analyze';

export type MarkStyle =
  | 'box'
  | 'cyan'
  | 'bold'
  | 'orange'
  | 'magenta'
  | 'green'
  | 'pink';

interface WordBox {
  el: HTMLElement;
  index: number;
  paraId: number;
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
  multiLine: boolean;
  analysis: WordAnalysis;
  decided: boolean;
  marked: boolean;
}

interface PendingAction {
  runAt: number;
  cancelled: boolean;
  fn: () => void;
}

const CELL_SIZE = 64;

const POP_STYLE_COLORS: Partial<Record<MarkStyle, { bg: string; border?: string }>> = {
  box: { bg: 'transparent', border: '1.5px solid rgba(38, 34, 28, 0.78)' },
  cyan: { bg: '#66d6cf' },
  orange: { bg: '#ef6c56', border: '1px solid rgba(120, 38, 24, 0.5)' },
  magenta: { bg: '#d93bb1' },
};

const STYLE_CLASS: Record<MarkStyle, string> = {
  box: 'm-box',
  cyan: 'm-cyan',
  bold: 'm-bold',
  orange: 'm-orange',
  magenta: 'm-magenta',
  green: 'm-green',
  pink: 'm-pink',
};

const ALL_MARK_CLASSES = [
  'm-box',
  'm-cyan',
  'm-bold',
  'm-orange',
  'm-magenta',
  'm-green',
  'm-pink',
  'm-kr-num',
  'm-kr-unit',
  'm-model',
];

function pickStyle(r: number): MarkStyle {
  if (r < 0.34) return 'box';
  if (r < 0.58) return 'cyan';
  if (r < 0.67) return 'bold';
  if (r < 0.77) return 'orange';
  if (r < 0.85) return 'magenta';
  if (r < 0.93) return 'green';
  return 'pink';
}

export class MarkEngine {
  private sheetEl: HTMLElement;
  private popHostEl: HTMLElement;
  private seed: number;
  private words: WordBox[] = [];
  private grid = new Map<string, WordBox[]>();
  private paraRanges = new Map<number, { start: number; end: number; bottom: number }>();

  density = 0.42;
  private modelMarked = false;
  private armed = false;
  private clearedAnchor: { x: number; y: number } | null = null;
  private pendingActions: PendingAction[] = [];
  private activePopNodes = new Set<HTMLElement>();
  private nowMs = 0;

  // Layout offsets synced by Stage (never read during frame)
  pageOffsetX = 0;
  pageOffsetY = 0;
  scrollTop = 0;
  onReflow?: (paraId: number, deltaY: number) => void;

  constructor(
    sheetEl: HTMLElement,
    popHostEl: HTMLElement,
    arxivId: string,
    title: string
  ) {
    this.sheetEl = sheetEl;
    this.popHostEl = popHostEl;
    this.seed = fnv1a32(arxivId);
    this.initWords(title);
    this.measureAll();
  }

  private initWords(title: string): void {
    const spans = Array.from(this.sheetEl.querySelectorAll<HTMLElement>('span.w'));
    const rawWords: Array<{ text: string; paraId: number; el: HTMLElement; index: number }> = [];
    const paraTextMap = new Map<number, string[]>();

    for (let idx = 0; idx < spans.length; idx++) {
      const el = spans[idx];
      const paraEl = el.closest<HTMLElement>('[data-para-id]');
      const paraId = paraEl ? Number(paraEl.dataset.paraId ?? '0') : 0;
      const text = el.textContent ?? '';
      rawWords.push({ text, paraId, el, index: idx });
      const arr = paraTextMap.get(paraId);
      if (arr) arr.push(text);
      else paraTextMap.set(paraId, [text]);
    }

    const paragraphs = Array.from(paraTextMap.values()).map((arr) => arr.join(' '));
    const { items } = analyzeWords(rawWords, title, paragraphs);

    this.words = rawWords.map((rw, idx) => ({
      el: rw.el,
      index: rw.index,
      paraId: rw.paraId,
      x: 0,
      y: 0,
      w: 0,
      h: 0,
      cx: 0,
      cy: 0,
      multiLine: false,
      analysis: items[idx],
      decided: false,
      marked: false,
    }));
  }

  measureAll(): void {
    this.grid.clear();
    this.paraRanges.clear();
    const sheetRect = this.sheetEl.getBoundingClientRect();

    for (let i = 0; i < this.words.length; i++) {
      const wb = this.words[i];
      const rect = wb.el.getBoundingClientRect();
      wb.x = rect.left - sheetRect.left;
      wb.y = rect.top - sheetRect.top;
      wb.w = rect.width;
      wb.h = rect.height;
      wb.cx = wb.x + wb.w * 0.5;
      wb.cy = wb.y + wb.h * 0.5;
      wb.multiLine = wb.el.getClientRects().length > 1;

      this.insertIntoGrid(wb);

      const range = this.paraRanges.get(wb.paraId);
      const bottom = wb.y + wb.h;
      if (!range) {
        this.paraRanges.set(wb.paraId, { start: i, end: i, bottom });
      } else {
        range.end = i;
        if (bottom > range.bottom) range.bottom = bottom;
      }
    }
  }

  private insertIntoGrid(wb: WordBox): void {
    const gx0 = Math.floor(wb.x / CELL_SIZE);
    const gx1 = Math.floor((wb.x + wb.w) / CELL_SIZE);
    const gy0 = Math.floor(wb.y / CELL_SIZE);
    const gy1 = Math.floor((wb.y + wb.h) / CELL_SIZE);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gy = gy0; gy <= gy1; gy++) {
        const key = `${gx},${gy}`;
        let bucket = this.grid.get(key);
        if (!bucket) {
          bucket = [];
          this.grid.set(key, bucket);
        }
        bucket.push(wb);
      }
    }
  }

  private rebuildGrid(): void {
    this.grid.clear();
    for (const wb of this.words) {
      this.insertIntoGrid(wb);
    }
  }

  private remeasureParagraphAndShift(paraId: number): void {
    const range = this.paraRanges.get(paraId);
    if (!range) return;

    const oldBottom = range.bottom;
    const sheetRect = this.sheetEl.getBoundingClientRect();
    let newBottom = 0;

    for (let i = range.start; i <= range.end; i++) {
      const wb = this.words[i];
      const rect = wb.el.getBoundingClientRect();
      wb.x = rect.left - sheetRect.left;
      wb.y = rect.top - sheetRect.top;
      wb.w = rect.width;
      wb.h = rect.height;
      wb.cx = wb.x + wb.w * 0.5;
      wb.cy = wb.y + wb.h * 0.5;
      wb.multiLine = wb.el.getClientRects().length > 1;
      if (wb.y + wb.h > newBottom) newBottom = wb.y + wb.h;
    }

    range.bottom = newBottom;
    const deltaY = newBottom - oldBottom;

    if (Math.abs(deltaY) > 0.25) {
      for (let i = range.end + 1; i < this.words.length; i++) {
        const wb = this.words[i];
        wb.y += deltaY;
        wb.cy += deltaY;
      }
      for (const [pId, r] of this.paraRanges.entries()) {
        if (pId > paraId) {
          r.bottom += deltaY;
        }
      }
      this.onReflow?.(paraId, deltaY);
    }

    this.rebuildGrid();
  }

  clearMarks(spiderX: number, spiderY: number): void {
    for (const act of this.pendingActions) {
      act.cancelled = true;
    }
    this.pendingActions = [];

    for (const pop of this.activePopNodes) {
      pop.remove();
    }
    this.activePopNodes.clear();

    let hadModelReflow = false;
    for (const wb of this.words) {
      if (wb.el.classList.contains('m-model')) {
        hadModelReflow = true;
      }
      wb.el.classList.remove(...ALL_MARK_CLASSES);
      wb.decided = false;
      wb.marked = false;
    }
    this.modelMarked = false;
    this.clearedAnchor = { x: spiderX, y: spiderY };

    if (hadModelReflow) {
      this.measureAll();
    }
  }

  private schedule(delayMs: number, fn: () => void): void {
    if (delayMs <= 0) {
      fn();
      return;
    }
    this.pendingActions.push({
      runAt: this.nowMs + delayMs,
      cancelled: false,
      fn,
    });
  }

  private flushPendingActions(): void {
    if (this.pendingActions.length === 0) return;
    const remaining: PendingAction[] = [];
    for (const act of this.pendingActions) {
      if (act.cancelled) continue;
      if (this.nowMs >= act.runAt) {
        act.fn();
      } else {
        remaining.push(act);
      }
    }
    this.pendingActions = remaining;
  }

  private applyNormalMark(wb: WordBox, style: MarkStyle, delayMs: number): void {
    wb.marked = true;
    this.schedule(delayMs, () => {
      if (!wb.marked) return;
      const popSpec = POP_STYLE_COLORS[style];
      if (popSpec && !wb.multiLine) {
        const pop = document.createElement('div');
        pop.className = 'mark-pop-shape';
        pop.style.left = `${this.pageOffsetX + wb.x}px`;
        pop.style.top = `${this.pageOffsetY + wb.y - this.scrollTop}px`;
        pop.style.width = `${wb.w}px`;
        pop.style.height = `${wb.h}px`;
        pop.style.backgroundColor = popSpec.bg;
        if (popSpec.border) {
          pop.style.border = popSpec.border;
        }
        this.popHostEl.appendChild(pop);
        this.activePopNodes.add(pop);

        this.schedule(120, () => {
          pop.remove();
          this.activePopNodes.delete(pop);
          if (wb.marked) {
            wb.el.classList.add(STYLE_CLASS[style]);
          }
        });
      } else {
        wb.el.classList.add(STYLE_CLASS[style]);
      }
    });
  }

  private applyKeyResult(wb: WordBox, delayMs: number): void {
    const role = wb.analysis.keyResultRole;
    if (role === 'none') return;

    const markSingle = (target: WordBox, cls: string) => {
      target.decided = true;
      target.marked = true;
      this.schedule(delayMs, () => {
        if (target.marked) {
          target.el.classList.add(cls);
        }
      });
    };

    if (role === 'attached') {
      markSingle(wb, 'm-kr-num');
      return;
    }

    if (role === 'num') {
      markSingle(wb, 'm-kr-num');
      if (wb.analysis.keyResultPartner !== null) {
        const partner = this.words[wb.analysis.keyResultPartner];
        if (partner && !partner.decided) {
          markSingle(partner, 'm-kr-unit');
        }
      }
      return;
    }

    if (role === 'unit') {
      markSingle(wb, 'm-kr-unit');
      if (wb.analysis.keyResultPartner !== null) {
        const partner = this.words[wb.analysis.keyResultPartner];
        if (partner && !partner.decided) {
          markSingle(partner, 'm-kr-num');
        }
      }
    }
  }

  private applyModelMark(wb: WordBox): void {
    this.modelMarked = true;
    wb.decided = true;
    wb.marked = true;
    wb.el.classList.add('m-model');
    this.remeasureParagraphAndShift(wb.paraId);
  }

  private decideWord(wb: WordBox): void {
    if (wb.decided) return;
    wb.decided = true;

    // 1. Model name (first time reached)
    if (wb.analysis.isModelName && !this.modelMarked) {
      this.applyModelMark(wb);
      return;
    }

    // 2. Key results (always marked regardless of density)
    if (wb.analysis.keyResultRole !== 'none') {
      const delay = rand01(this.seed, wb.index, 11) * 70;
      this.applyKeyResult(wb, delay);
      return;
    }

    // 3. Only meaningful words get normal marks
    if (!wb.analysis.meaningful) return;

    const rDensity = rand01(this.seed, wb.index, 1);
    if (rDensity >= this.density) return;

    const rStyle = rand01(this.seed, wb.index, 2);
    const style = pickStyle(rStyle);
    const baseDelay = rand01(this.seed, wb.index, 3) * 70;

    if (style === 'cyan') {
      const runLen = 2 + Math.floor(rand01(this.seed, wb.index, 4) * 7); // 2..8
      let highlightedCount = 0;
      for (let idx = wb.index; idx < this.words.length && highlightedCount < runLen; idx++) {
        const cur = this.words[idx];
        if (cur.paraId !== wb.paraId) break;
        if (idx !== wb.index && cur.decided) break;
        if (cur.analysis.keyResultRole !== 'none') break;
        if (cur.analysis.isModelName && !this.modelMarked) break;

        cur.decided = true;
        if (!cur.analysis.meaningful) {
          // Filler words inside the run are skipped, not highlighted
          continue;
        }
        const sweepDelay = baseDelay + highlightedCount * 28;
        this.applyNormalMark(cur, 'cyan', sweepDelay);
        highlightedCount += 1;
      }
      return;
    }

    this.applyNormalMark(wb, style, baseDelay);
  }

  update(
    dtMs: number,
    spiderX: number,
    spiderY: number,
    spiderMaxSpeed: number,
    lineHeight: number
  ): void {
    this.nowMs += dtMs;
    this.flushPendingActions();

    if (!this.armed) {
      if (spiderMaxSpeed > 30) {
        this.armed = true;
      } else {
        return;
      }
    }

    if (this.clearedAnchor) {
      const d = Math.hypot(
        spiderX - this.clearedAnchor.x,
        spiderY - this.clearedAnchor.y
      );
      if (d < 1.5 * lineHeight) {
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

    const seen = new Set<number>();
    const newlyReached: WordBox[] = [];

    for (let gx = minGx; gx <= maxGx; gx++) {
      for (let gy = minGy; gy <= maxGy; gy++) {
        const bucket = this.grid.get(`${gx},${gy}`);
        if (!bucket) continue;
        for (const wb of bucket) {
          if (wb.decided || seen.has(wb.index)) continue;
          seen.add(wb.index);
          const nx = (wb.cx - spiderX) / rx;
          const ny = (wb.cy - spiderY) / ry;
          if (nx * nx + ny * ny <= 1) {
            newlyReached.push(wb);
          }
        }
      }
    }

    if (newlyReached.length > 0) {
      newlyReached.sort((a, b) => a.index - b.index);
      for (const wb of newlyReached) {
        this.decideWord(wb);
      }
    }
  }
}
