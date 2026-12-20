export interface ParsedArxivId {
  base: string;
  version: string | null;
  full: string;
}

const NEW_STYLE_RE = /^(\d{4}\.\d{4,5})(?:v(\d+))?$/i;
const OLD_STYLE_RE = /^([a-z-]+)(?:\.([a-z-]+))?\/(\d{7})(?:v(\d+))?$/i;

const ARXIV_URL_RE =
  /^(?:https?:\/\/)?(?:(?:www\.|export\.)?arxiv\.org)\/(abs|pdf|html)\/(.+)$/i;

const KNOWN_OLD_ARCHIVES = new Set([
  'acc-phys',
  'adap-org',
  'alg-geom',
  'ao-sci',
  'astro-ph',
  'atom-ph',
  'bayes-an',
  'chao-dyn',
  'chem-ph',
  'cmp-lg',
  'comp-gas',
  'cond-mat',
  'cs',
  'dg-ga',
  'funct-an',
  'gr-qc',
  'hep-ex',
  'hep-lat',
  'hep-ph',
  'hep-th',
  'math',
  'math-ph',
  'mtrl-th',
  'nlin',
  'nucl-ex',
  'nucl-th',
  'patt-sol',
  'physics',
  'plasm-ph',
  'q-alg',
  'q-bio',
  'q-fin',
  'quant-ph',
  'solv-int',
  'stat',
  'supr-con',
]);

export function parseArxivId(input: string): ParsedArxivId | null {
  let raw = input.trim();
  if (!raw) return null;

  // Allow optional "arXiv:" prefix
  if (/^arxiv:/i.test(raw)) {
    raw = raw.slice(6).trim();
  }

  let candidate = raw;

  const urlMatch = ARXIV_URL_RE.exec(raw);
  if (urlMatch) {
    const kind = urlMatch[1].toLowerCase();
    candidate = urlMatch[2];
    // Strip query string and hash
    candidate = candidate.split(/[?#]/)[0];
    // Strip trailing slashes
    candidate = candidate.replace(/\/+$/, '');
    if (kind === 'pdf' || /\.pdf$/i.test(candidate)) {
      candidate = candidate.replace(/\.pdf$/i, '');
    }
  } else {
    // Reject non-arXiv URLs or domain-like inputs
    if (/^[a-z]+:\/\//i.test(raw) || /(?:^|\.)[a-z]{2,}\//i.test(raw)) {
      // Wait: old-style IDs like math.AG/0601001 match <word>.<word>/...
      // Only treat as URL if it isn't a known old-style archive
      const oldTest = OLD_STYLE_RE.exec(raw.split(/[?#]/)[0].replace(/\/+$/, ''));
      if (!oldTest || !KNOWN_OLD_ARCHIVES.has(oldTest[1].toLowerCase())) {
        return null;
      }
    }
    candidate = candidate.split(/[?#]/)[0].replace(/\/+$/, '').replace(/\.pdf$/i, '');
  }

  const newMatch = NEW_STYLE_RE.exec(candidate);
  if (newMatch) {
    const base = newMatch[1];
    const verDigits = newMatch[2];
    if (verDigits !== undefined && Number(verDigits) < 1) return null;
    const version = verDigits ? `v${verDigits}` : null;
    return {
      base,
      version,
      full: version ? `${base}${version}` : base,
    };
  }

  const oldMatch = OLD_STYLE_RE.exec(candidate);
  if (oldMatch) {
    const archive = oldMatch[1].toLowerCase();
    if (!KNOWN_OLD_ARCHIVES.has(archive)) return null;
    const subjectClass = oldMatch[2] ? oldMatch[2].toUpperCase() : null;
    const number = oldMatch[3];
    const verDigits = oldMatch[4];
    if (verDigits !== undefined && Number(verDigits) < 1) return null;
    const base = subjectClass ? `${archive}.${subjectClass}/${number}` : `${archive}/${number}`;
    const version = verDigits ? `v${verDigits}` : null;
    return {
      base,
      version,
      full: version ? `${base}${version}` : base,
    };
  }

  return null;
}

export function getArxivCacheKey(parsed: ParsedArxivId): string {
  return parsed.full.replace(/\//g, '_');
}
