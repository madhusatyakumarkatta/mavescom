import express from 'express';
import { getPaper, PaperError } from './arxiv.js';

const PORT = Number(process.env.PORT || 8787);
const app = express();

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/paper/*', async (req, res) => {
  const param0 = (req.params as Record<string, string | string[] | undefined>)[0];
  const rawParam = Array.isArray(param0) ? param0.join('/') : (param0 ?? '');
  const rawId = decodeURIComponent(rawParam);
  const refresh = req.query.refresh === '1' || req.query.refresh === 'true';

  try {
    const paper = await getPaper(rawId, { refresh });
    res.json(paper);
  } catch (err) {
    if (err instanceof PaperError) {
      res.status(err.status).json({ error: err.code, message: err.message });
      return;
    }
    console.error('Unexpected server error:', err);
    res.status(500).json({
      error: 'internal',
      message: 'An unexpected internal error occurred while loading this paper.',
    });
  }
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(`Paper Crawler API listening on http://127.0.0.1:${PORT}`);
});
