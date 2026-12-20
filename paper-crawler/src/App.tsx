import React, { useCallback, useEffect, useRef, useState } from 'react';
import { parseArxivId } from '../shared/arxiv';
import type { ApiErrorResponse, Paper } from '../shared/types';
import { PaperErrorView } from './components/PaperErrorView';
import { PaperSkeleton } from './components/PaperSkeleton';
import { SidePanel } from './components/SidePanel';
import { StartPage } from './components/StartPage';
import { PaperView } from './paper/PaperView';
import { Stage } from './stage/Stage';

const LS_SPEED = 'paper-crawler:speed';
const LS_DENSITY = 'paper-crawler:density';
const LS_PANEL = 'paper-crawler:panelOpen';

function readStoredNumber(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const n = Number(raw);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  } catch {
    return fallback;
  }
}

function readStoredBool(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return raw === 'true';
  } catch {
    return fallback;
  }
}

function getQueryPaper(): { paperId: string | null; timescale: number } {
  const params = new URLSearchParams(window.location.search);
  const rawPaper = params.get('paper');
  const rawScale = Number(params.get('timescale'));
  const timescale = Number.isFinite(rawScale) && rawScale > 0 ? rawScale : 1;
  if (!rawPaper) return { paperId: null, timescale };
  const parsed = parseArxivId(rawPaper);
  return { paperId: parsed ? parsed.full : rawPaper.trim(), timescale };
}

interface FetchErrorState {
  title: string;
  message: string;
  canRetry: boolean;
}

export const App: React.FC = () => {
  const initialQuery = getQueryPaper();
  const [paperId, setPaperId] = useState<string | null>(initialQuery.paperId);
  const [timescale, setTimescale] = useState<number>(initialQuery.timescale);
  const [paper, setPaper] = useState<Paper | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(initialQuery.paperId));
  const [fetchError, setFetchError] = useState<FetchErrorState | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  const [speed, setSpeed] = useState<number>(() => readStoredNumber(LS_SPEED, 0.6, 0, 1));
  const [density, setDensity] = useState<number>(() =>
    readStoredNumber(LS_DENSITY, 0.42, 0.1, 0.9)
  );
  const [panelOpen, setPanelOpen] = useState<boolean>(() => readStoredBool(LS_PANEL, true));
  const [paused, setPaused] = useState(false);
  const [autoCrawl, setAutoCrawl] = useState(false);
  const [cleanMode, setCleanMode] = useState(false);
  const [showFps, setShowFps] = useState(false);
  const [fpsInfo, setFpsInfo] = useState<{ fps: number; ms: number }>({ fps: 60, ms: 16.7 });

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const popHostRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<Stage | null>(null);

  // Persist settings
  useEffect(() => {
    try {
      localStorage.setItem(LS_SPEED, String(speed));
    } catch {
      // ignore storage quota errors
    }
    stageRef.current?.setSpeed(speed);
  }, [speed]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_DENSITY, String(density));
    } catch {
      // ignore
    }
    stageRef.current?.setDensity(density);
  }, [density]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_PANEL, String(panelOpen));
    } catch {
      // ignore
    }
  }, [panelOpen]);

  // Clean mode body class
  useEffect(() => {
    document.body.classList.toggle('clean-mode', cleanMode);
    return () => document.body.classList.remove('clean-mode');
  }, [cleanMode]);

  // Browser back/forward navigation
  useEffect(() => {
    const onPopState = () => {
      const q = getQueryPaper();
      setPaperId(q.paperId);
      setTimescale(q.timescale);
      setCleanMode(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateHome = useCallback(() => {
    const url = new URL(window.location.href);
    url.searchParams.delete('paper');
    window.history.pushState({}, '', url.pathname + url.search);
    setPaperId(null);
    setPaper(null);
    setFetchError(null);
    setLoading(false);
    setCleanMode(false);
    setPaused(false);
    setAutoCrawl(false);
  }, []);

  const navigateToPaper = useCallback((id: string) => {
    const url = new URL(window.location.href);
    url.searchParams.set('paper', id);
    window.history.pushState({}, '', url.pathname + url.search);
    setPaperId(id);
    setPaper(null);
    setFetchError(null);
    setLoading(true);
    setPaused(false);
    setAutoCrawl(false);
  }, []);

  // Fetch paper when paperId changes
  useEffect(() => {
    if (!paperId) {
      setPaper(null);
      setLoading(false);
      setFetchError(null);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setFetchError(null);
    setPaper(null);

    (async () => {
      try {
        const res = await fetch(`/api/paper/${encodeURIComponent(paperId)}`, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;

        const contentType = res.headers.get('content-type') ?? '';
        if (!contentType.includes('application/json')) {
          // Likely Vite proxy 502/504 when Express server isn't running
          setFetchError({
            title: 'Server is not running',
            message:
              'Cannot reach the Paper Crawler API server. Start it with npm run dev.',
            canRetry: true,
          });
          setLoading(false);
          return;
        }

        const data = (await res.json()) as Paper | ApiErrorResponse;
        if (controller.signal.aborted) return;

        if (!res.ok) {
          const err = data as ApiErrorResponse;
          const title =
            err.error === 'bad_id'
              ? 'Invalid arXiv link'
              : err.error === 'not_found'
                ? 'Paper not found'
                : err.error === 'arxiv_down'
                  ? 'arXiv is unavailable'
                  : 'Failed to load paper';
          setFetchError({
            title,
            message: err.message || 'Unable to fetch this paper.',
            canRetry: err.error === 'arxiv_down' || err.error === 'internal',
          });
          setLoading(false);
          return;
        }

        setPaper(data as Paper);
        setLoading(false);
      } catch (err) {
        if (controller.signal.aborted) return;
        const isNetwork = err instanceof TypeError;
        setFetchError({
          title: isNetwork ? 'Server is not running' : 'Failed to load paper',
          message: isNetwork
            ? 'Cannot reach the Paper Crawler API server. Start it with npm run dev.'
            : 'An unexpected error occurred while loading the paper.',
          canRetry: true,
        });
        setLoading(false);
      }
    })();

    return () => controller.abort();
  }, [paperId, retryToken]);

  // Update document title
  useEffect(() => {
    if (paper) {
      document.title = `${paper.title} — Paper Crawler`;
    } else {
      document.title = 'Paper Crawler';
    }
  }, [paper]);

  // Mount / dispose Stage when paper is ready
  useEffect(() => {
    if (!paper || !viewportRef.current || !sheetRef.current || !canvasRef.current || !popHostRef.current) {
      return;
    }

    const stage = new Stage({
      viewportEl: viewportRef.current,
      sheetEl: sheetRef.current,
      canvasEl: canvasRef.current,
      popHostEl: popHostRef.current,
      arxivId: paper.id,
      title: paper.title,
      speed,
      density,
      timescale,
      callbacks: {
        onPausedChange: setPaused,
        onAutoCrawlChange: setAutoCrawl,
        onFpsUpdate: (fps, ms) => setFpsInfo({ fps, ms }),
      },
    });
    stageRef.current = stage;

    return () => {
      stage.dispose();
      stageRef.current = null;
    };
    // Only recreate Stage when the Paper object changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paper]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!paperId) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable
        ) {
          return;
        }
      }

      if (e.code === 'Space') {
        if (!stageRef.current) return;
        e.preventDefault();
        stageRef.current.togglePaused();
      } else if (e.code === 'KeyA') {
        if (!stageRef.current) return;
        e.preventDefault();
        stageRef.current.toggleAutoCrawl();
      } else if (e.code === 'KeyC') {
        e.preventDefault();
        setCleanMode((v) => !v);
      } else if (e.code === 'Escape') {
        setCleanMode((v) => (v ? false : v));
      } else if (e.code === 'KeyH') {
        e.preventDefault();
        setPanelOpen((v) => !v);
      } else if (e.code === 'KeyF') {
        e.preventDefault();
        setShowFps((v) => !v);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paperId]);

  if (!paperId) {
    return <StartPage onOpenPaper={navigateToPaper} />;
  }

  const showPanel = panelOpen && !cleanMode;

  return (
    <div className="app-shell">
      <header className={`toolbar${cleanMode ? ' is-hidden' : ''}`}>
        <div className="toolbar-left">
          <button type="button" className="toolbar-brand" onClick={navigateHome}>
            Paper Crawler
          </button>
          <span className="toolbar-arxiv-id">arXiv:{paper?.id ?? paperId}</span>
        </div>

        <div className="toolbar-right">
          {paused && (
            <span className="paused-pill">Paused · Space to resume</span>
          )}
          <button
            type="button"
            className={`tool-btn${autoCrawl ? ' is-active' : ''}`}
            onClick={() => stageRef.current?.toggleAutoCrawl()}
            disabled={!paper}
          >
            <span>Auto crawl</span>
            <span className="keycap">A</span>
          </button>
          <button
            type="button"
            className={`tool-btn${cleanMode ? ' is-active' : ''}`}
            onClick={() => setCleanMode((v) => !v)}
          >
            <span>Clean</span>
            <span className="keycap">C</span>
          </button>
          <button
            type="button"
            className={`tool-btn${panelOpen ? ' is-active' : ''}`}
            onClick={() => setPanelOpen((v) => !v)}
          >
            <span>Panel</span>
            <span className="keycap">H</span>
          </button>
        </div>
      </header>

      {showFps && (
        <div className="fps-hud">
          {fpsInfo.fps} fps · {fpsInfo.ms.toFixed(1)} ms
        </div>
      )}

      <div className="workspace">
        <div
          ref={viewportRef}
          className={`paper-viewport${cleanMode ? ' clean-scroll' : ''}`}
        >
          {loading && <PaperSkeleton />}

          {!loading && fetchError && (
            <PaperErrorView
              title={fetchError.title}
              message={fetchError.message}
              canRetry={fetchError.canRetry}
              onBack={navigateHome}
              onRetry={() => setRetryToken((n) => n + 1)}
            />
          )}

          {!loading && !fetchError && paper && (
            <PaperView paper={paper} sheetRef={sheetRef} />
          )}

          <div ref={popHostRef} aria-hidden="true" />
          <canvas ref={canvasRef} className="spider-overlay" />
        </div>

        <SidePanel
          open={showPanel}
          speed={speed}
          density={density}
          onSpeedChange={setSpeed}
          onDensityChange={setDensity}
          onClearMarks={() => stageRef.current?.clearMarks()}
        />
      </div>
    </div>
  );
};

export default App;
