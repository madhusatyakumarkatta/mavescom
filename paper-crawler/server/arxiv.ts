import fs from 'node:fs/promises';
import path from 'node:path';
import * as cheerio from 'cheerio';
import { getArxivCacheKey, parseArxivId, type ParsedArxivId } from '../shared/arxiv.js';
import type { ApiErrorCode, Paper } from '../shared/types.js';
import {
  extractLicenseFromCheerio,
  parseLatexMlHtml,
  PARSER_VERSION,
  type AtomMetadata,
} from './parser.js';

const CACHE_DIR = path.resolve(process.cwd(), 'cache');
const RAW_DIR = path.join(CACHE_DIR, 'raw');
const USER_AGENT = 'PaperCrawler/1.0 (local research reader)';
const FETCH_TIMEOUT_MS = 20_000;
const ATOM_DELAY_MS = 3_000;

export class PaperError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;

  constructor(code: ApiErrorCode, message: string) {
    super(message);
    this.code = code;
    this.status =
      code === 'bad_id'
        ? 400
        : code === 'not_found'
          ? 404
          : code === 'arxiv_down'
            ? 502
            : 500;
  }
}

let atomQueue: Promise<void> = Promise.resolve();
let lastAtomAt = 0;

async function scheduleAtomCall<T>(fn: () => Promise<T>): Promise<T> {
  const run = atomQueue.then(async () => {
    const elapsed = Date.now() - lastAtomAt;
    if (lastAtomAt > 0 && elapsed < ATOM_DELAY_MS) {
      await new Promise((r) => setTimeout(r, ATOM_DELAY_MS - elapsed));
    }
    try {
      return await fn();
    } finally {
      lastAtomAt = Date.now();
    }
  });
  atomQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

async function fetchWithTimeout(url: string): Promise<Response> {
  return fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
}

function isLatexMlPage(html: string, finalUrl: string): boolean {
  if (/\/abs\//i.test(finalUrl)) return false;
  return html.includes('ltx_document') && html.includes('ltx_title');
}

function parseAtomXml(xml: string, parsed: ParsedArxivId): AtomMetadata {
  const $ = cheerio.load(xml, { xmlMode: true });
  const entry = $('feed > entry').first();
  if (entry.length === 0) {
    throw new PaperError('not_found', `Paper arXiv:${parsed.full} was not found.`);
  }

  const entryId = entry.find('id').first().text().trim();
  const rawTitle = entry.find('title').first().text().replace(/\s+/g, ' ').trim();
  if (entryId.includes('/api/errors') || rawTitle.toLowerCase() === 'error') {
    throw new PaperError('not_found', `Paper arXiv:${parsed.full} was not found.`);
  }

  const authors: string[] = [];
  entry.find('author > name').each((_, el) => {
    const name = $(el).text().replace(/\s+/g, ' ').trim();
    if (name) authors.push(name);
  });

  const publishedRaw = entry.find('published').first().text().trim();
  const published = publishedRaw ? publishedRaw.slice(0, 10) : null;

  const absLink =
    entry.find('link[rel="alternate"]').attr('href')?.trim() ||
    `https://arxiv.org/abs/${parsed.full}`;

  const abstract = entry.find('summary').first().text().replace(/\s+/g, ' ').trim();

  return {
    title: rawTitle || `arXiv:${parsed.full}`,
    authors,
    published,
    absUrl: absLink.replace(/^http:\/\//i, 'https://'),
    abstract,
  };
}

async function ensureDirs(): Promise<void> {
  await fs.mkdir(RAW_DIR, { recursive: true });
}

async function readFileIfExists(filePath: string): Promise<string | null> {
  try {
    return await fs.readFile(filePath, 'utf-8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

interface RawMetaFile {
  source: 'arxiv-html' | 'ar5iv' | 'abstract-only';
}

async function fetchAndCacheRaw(
  parsed: ParsedArxivId,
  key: string,
  refresh: boolean
): Promise<{
  atomXml: string;
  html: string | null;
  source: 'arxiv-html' | 'ar5iv' | 'abstract-only';
  absHtml: string | null;
}> {
  await ensureDirs();

  const atomPath = path.join(RAW_DIR, `${key}.atom.xml`);
  const htmlPath = path.join(RAW_DIR, `${key}.html`);
  const metaPath = path.join(RAW_DIR, `${key}.meta.json`);
  const absPath = path.join(RAW_DIR, `${key}.abs.html`);

  if (!refresh) {
    const cachedAtom = await readFileIfExists(atomPath);
    const cachedMetaStr = await readFileIfExists(metaPath);
    if (cachedAtom && cachedMetaStr) {
      try {
        const cachedMeta = JSON.parse(cachedMetaStr) as RawMetaFile;
        const cachedHtml =
          cachedMeta.source === 'abstract-only' ? null : await readFileIfExists(htmlPath);
        const cachedAbs = await readFileIfExists(absPath);
        if (cachedMeta.source === 'abstract-only' || cachedHtml) {
          return {
            atomXml: cachedAtom,
            html: cachedHtml,
            source: cachedMeta.source,
            absHtml: cachedAbs,
          };
        }
      } catch {
        // Fall through to fresh fetch
      }
    }
  }

  // 1. Metadata from arXiv Atom API (serialized with >= 3s gap)
  let atomXml: string;
  try {
    atomXml = await scheduleAtomCall(async () => {
      const res = await fetchWithTimeout(
        `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(parsed.full)}`
      );
      if (!res.ok) {
        throw new PaperError(
          'arxiv_down',
          `arXiv API returned HTTP ${res.status}. Please try again shortly.`
        );
      }
      return await res.text();
    });
  } catch (err) {
    if (err instanceof PaperError) throw err;
    throw new PaperError(
      'arxiv_down',
      'Could not reach arXiv metadata API. Check your connection or try again.'
    );
  }

  // Validate entry before writing raw cache
  parseAtomXml(atomXml, parsed);

  // 2. Full text: arxiv.org/html/<id> first, then ar5iv.labs.arxiv.org/html/<id>
  let html: string | null = null;
  let source: 'arxiv-html' | 'ar5iv' | 'abstract-only' = 'abstract-only';

  const htmlCandidates: Array<{ url: string; source: 'arxiv-html' | 'ar5iv' }> = [
    { url: `https://arxiv.org/html/${parsed.full}`, source: 'arxiv-html' },
    { url: `https://ar5iv.labs.arxiv.org/html/${parsed.full}`, source: 'ar5iv' },
  ];

  for (const cand of htmlCandidates) {
    try {
      const res = await fetchWithTimeout(cand.url);
      if (!res.ok) continue;
      const text = await res.text();
      if (isLatexMlPage(text, res.url)) {
        html = text;
        source = cand.source;
        break;
      }
    } catch {
      // Try next source
    }
  }

  // 3. License fallback from abs page if #license-tr isn't present in HTML
  let absHtml: string | null = null;
  const hasInlineLicense = html ? html.includes('id="license-tr"') || html.includes("id='license-tr'") : false;
  if (!hasInlineLicense) {
    try {
      const absRes = await fetchWithTimeout(`https://arxiv.org/abs/${parsed.full}`);
      if (absRes.ok) {
        absHtml = await absRes.text();
      }
    } catch {
      // License is optional if abs page fails
    }
  }

  await fs.writeFile(atomPath, atomXml, 'utf-8');
  await fs.writeFile(metaPath, JSON.stringify({ source } satisfies RawMetaFile), 'utf-8');
  if (html !== null) {
    await fs.writeFile(htmlPath, html, 'utf-8');
  }
  if (absHtml !== null) {
    await fs.writeFile(absPath, absHtml, 'utf-8');
  }

  return { atomXml, html, source, absHtml };
}

function buildPaperFromRaw(
  parsed: ParsedArxivId,
  raw: {
    atomXml: string;
    html: string | null;
    source: 'arxiv-html' | 'ar5iv' | 'abstract-only';
    absHtml: string | null;
  }
): Paper {
  const meta = parseAtomXml(raw.atomXml, parsed);

  let fallbackLicense: { name: string; url: string | null } | null = null;
  if (raw.absHtml) {
    const $abs = cheerio.load(raw.absHtml);
    fallbackLicense = extractLicenseFromCheerio($abs, '.abs-license a');
  }

  if (raw.html && (raw.source === 'arxiv-html' || raw.source === 'ar5iv')) {
    return parseLatexMlHtml(raw.html, meta, parsed.full, raw.source, fallbackLicense);
  }

  return {
    id: parsed.full,
    title: meta.title,
    authors: meta.authors,
    published: meta.published,
    absUrl: meta.absUrl,
    license: fallbackLicense,
    source: 'abstract-only',
    notices: [
      {
        kind: 'p',
        inlines: [
          {
            t: 'text',
            v: 'Full HTML text is unavailable on arXiv and ar5iv for this paper; displaying the abstract only.',
            i: true,
          },
        ],
      },
    ],
    abstract: meta.abstract
      ? [{ kind: 'p', inlines: [{ t: 'text', v: meta.abstract }] }]
      : [],
    sections: [],
    parserVersion: PARSER_VERSION,
  };
}

const inFlight = new Map<string, Promise<Paper>>();

export async function getPaper(
  rawInput: string,
  options: { refresh?: boolean } = {}
): Promise<Paper> {
  const parsed = parseArxivId(rawInput);
  if (!parsed) {
    throw new PaperError('bad_id', 'Invalid arXiv ID or URL.');
  }

  const key = getArxivCacheKey(parsed);
  const refresh = Boolean(options.refresh);
  const inflightKey = refresh ? `${key}::refresh` : key;

  const existing = inFlight.get(inflightKey);
  if (existing) return existing;

  const promise = (async () => {
    const cachePath = path.join(CACHE_DIR, `${key}.json`);

    if (!refresh) {
      const cachedJson = await readFileIfExists(cachePath);
      if (cachedJson) {
        try {
          const cachedPaper = JSON.parse(cachedJson) as Paper;
          if (cachedPaper.parserVersion >= PARSER_VERSION) {
            return cachedPaper;
          }
        } catch {
          // Re-parse below
        }
      }
    }

    const raw = await fetchAndCacheRaw(parsed, key, refresh);
    const paper = buildPaperFromRaw(parsed, raw);

    await ensureDirs();
    await fs.writeFile(cachePath, JSON.stringify(paper, null, 2), 'utf-8');
    return paper;
  })().finally(() => {
    inFlight.delete(inflightKey);
  });

  inFlight.set(inflightKey, promise);
  return promise;
}
