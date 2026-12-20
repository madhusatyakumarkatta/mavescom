import React, { useEffect, useRef } from 'react';
import { Spider } from '../spider/Spider';

interface SidePanelProps {
  open: boolean;
  speed: number;
  density: number;
  onSpeedChange: (val: number) => void;
  onDensityChange: (val: number) => void;
  onClearMarks: () => void;
}

const TEXT_BARS = [
  { x: 0.1, y: 0.22, w: 0.34 },
  { x: 0.48, y: 0.22, w: 0.41 },
  { x: 0.1, y: 0.38, w: 0.56 },
  { x: 0.7, y: 0.38, w: 0.18 },
  { x: 0.1, y: 0.54, w: 0.28 },
  { x: 0.42, y: 0.54, w: 0.46 },
  { x: 0.1, y: 0.7, w: 0.62 },
  { x: 0.76, y: 0.7, w: 0.14 },
  { x: 0.1, y: 0.86, w: 0.44 },
];

export const SidePanel: React.FC<SidePanelProps> = ({
  open,
  speed,
  density,
  onSpeedChange,
  onDensityChange,
  onClearMarks,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const speedRef = useRef(speed);
  speedRef.current = speed;

  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cssW = canvas.clientWidth || 208;
    let cssH = canvas.clientHeight || 120;
    const syncSize = () => {
      const dpr = window.devicePixelRatio || 1;
      cssW = canvas.clientWidth || 208;
      cssH = canvas.clientHeight || 120;
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    syncSize();

    const spider = new Spider(cssW * 0.5, cssH * 0.55, 11, 42);
    let rafId = 0;
    let lastTime = performance.now();
    let phase = 0;
    let pauseTimer = 0;
    let nextPauseAt = 3.2;

    const ro = new ResizeObserver(() => syncSize());
    ro.observe(canvas);

    const tick = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      spider.speedSetting = speedRef.current;

      if (pauseTimer > 0) {
        pauseTimer -= dt;
        spider.update(dt, null);
      } else {
        phase += dt * (0.75 + speedRef.current * 0.65);
        nextPauseAt -= dt;
        if (nextPauseAt <= 0) {
          pauseTimer = 0.55;
          nextPauseAt = 2.8 + (Math.sin(phase * 1.7) + 1) * 1.1;
        }
        const cx = cssW * 0.5;
        const cy = cssH * 0.55;
        const rx = cssW * 0.31;
        const ry = cssH * 0.25;
        const tx = cx + Math.sin(phase) * rx;
        const ty = cy + Math.sin(phase * 2) * ry * 0.65;
        spider.update(dt, { x: tx, y: ty });
      }

      ctx.clearRect(0, 0, cssW, cssH);

      // Faint grey "text" bars
      ctx.fillStyle = '#e7e1d5';
      for (const bar of TEXT_BARS) {
        ctx.fillRect(bar.x * cssW, bar.y * cssH, bar.w * cssW, 4);
      }

      spider.draw(ctx, 0, 0, 0);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [open]);

  const speedPct = Math.round(speed * 100);
  const densityPct = Math.round(((density - 0.1) / 0.8) * 100);

  return (
    <aside className={`side-panel-wrap${open ? '' : ' is-collapsed'}`} aria-hidden={!open}>
      <div className="side-panel">
        <div className="panel-section">
          <h3 className="panel-label">Spider</h3>
          <div className="spider-card">
            <canvas ref={canvasRef} className="spider-preview-canvas" />
            <div className="spider-card-text">
              <strong>Spider.</strong> Long-legged crawler. Marks every word it walks over.
            </div>
          </div>
        </div>

        <div className="panel-section">
          <h3 className="panel-label">Settings</h3>

          <div className="setting-row">
            <div className="setting-header">
              <label htmlFor="speed-slider">Speed</label>
              <span className="setting-value">{speedPct}</span>
            </div>
            <input
              id="speed-slider"
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={speed}
              onChange={(e) => onSpeedChange(Number(e.target.value))}
              className="brown-slider"
              style={{
                background: `linear-gradient(to right, #6f4a30 0%, #6f4a30 ${speedPct}%, #e5ddd0 ${speedPct}%, #e5ddd0 100%)`,
              }}
            />
          </div>

          <div className="setting-row">
            <div className="setting-header">
              <label htmlFor="density-slider">Highlight density</label>
              <span className="setting-value">{Math.round(density * 100)}%</span>
            </div>
            <input
              id="density-slider"
              type="range"
              min={0.1}
              max={0.9}
              step={0.01}
              value={density}
              onChange={(e) => onDensityChange(Number(e.target.value))}
              className="brown-slider"
              style={{
                background: `linear-gradient(to right, #6f4a30 0%, #6f4a30 ${densityPct}%, #e5ddd0 ${densityPct}%, #e5ddd0 100%)`,
              }}
            />
          </div>

          <button type="button" className="clear-marks-btn" onClick={onClearMarks}>
            Clear marks
          </button>
        </div>

        <div className="panel-section">
          <h3 className="panel-label">Keys</h3>
          <ul className="keys-list">
            <li>
              <span className="key-badge">Mouse</span>
              <span className="key-desc">Follow cursor, edge scroll</span>
            </li>
            <li>
              <span className="key-badge">Space</span>
              <span className="key-desc">Pause / resume</span>
            </li>
            <li>
              <span className="key-badge">A</span>
              <span className="key-desc">Auto crawl on / off</span>
            </li>
            <li>
              <span className="key-badge">C</span>
              <span className="key-desc">Clean mode (Esc exits)</span>
            </li>
            <li>
              <span className="key-badge">H</span>
              <span className="key-desc">Hide / show panel</span>
            </li>
            <li>
              <span className="key-badge">F</span>
              <span className="key-desc">Toggle frame rate</span>
            </li>
          </ul>
        </div>
      </div>
    </aside>
  );
};
