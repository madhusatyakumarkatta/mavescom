const FILLER_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'nor', 'so', 'yet', 'for',
  'of', 'in', 'on', 'at', 'to', 'by', 'as', 'from', 'with', 'into', 'onto',
  'upon', 'over', 'under', 'above', 'below', 'between', 'among', 'through',
  'during', 'before', 'after', 'around', 'about', 'against', 'within', 'without',
  'across', 'along', 'behind', 'beyond', 'near', 'per', 'via', 'vs',
  'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'shall', 'should',
  'can', 'could', 'may', 'might', 'must',
  'i', 'me', 'my', 'we', 'us', 'our', 'ours', 'you', 'your', 'yours',
  'he', 'him', 'his', 'she', 'her', 'hers', 'it', 'its', 'they', 'them', 'their', 'theirs',
  'this', 'that', 'these', 'those', 'which', 'who', 'whom', 'whose', 'what', 'where', 'when', 'why', 'how',
  'such', 'all', 'each', 'every', 'both', 'few', 'more', 'most', 'other', 'some', 'no', 'not', 'only',
  'own', 'same', 'than', 'too', 'very', 'just', 'also', 'even', 'still', 'yet',
  'however', 'thus', 'therefore', 'hence', 'moreover', 'furthermore', 'meanwhile',
  'instead', 'nevertheless', 'nonetheless', 'otherwise', 'accordingly', 'consequently',
  'while', 'whereas', 'although', 'though', 'because', 'since', 'unless', 'until', 'if', 'then',
  'there', 'here', 'well', 'either', 'neither', 'whether',
  'ie', 'i.e', 'eg', 'e.g', 'et', 'al', 'etc',
]);

const MODEL_IGNORE = new Set([
  'We', 'The', 'Section', 'Sections', 'Figure', 'Figures', 'Table', 'Tables',
  'Appendix', 'Algorithm', 'Equation', 'Theorem', 'Lemma', 'Proof', 'Proposition',
  'Corollary', 'Remark', 'Note', 'Abstract', 'Introduction', 'Conclusion', 'References',
  'Model', 'Models', 'Architecture', 'Network', 'Method', 'Methods', 'System', 'Approach',
  'Paper', 'Work', 'Results', 'Training', 'Analysis', 'Background', 'Related',
  'This', 'That', 'These', 'Those', 'Here', 'There', 'Our', 'Their',
  'In', 'On', 'At', 'By', 'For', 'With', 'From', 'As', 'To', 'Of', 'And', 'Or', 'But',
  'If', 'When', 'While', 'Using', 'Based', 'New', 'Simple', 'Deep', 'Large', 'Small',
  'A', 'An', 'I', 'II', 'III', 'IV', 'V', 'VI',
  'BLEU', 'F1', 'GPU', 'GPUs', 'CPU', 'CPUs', 'WMT', 'API', 'HTML', 'XML', 'PDF',
  'English', 'German', 'French', 'Chinese', 'Layer', 'Layers', 'Encoder', 'Decoder',
]);

export function fnv1a32(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function rand01(seed: number, wordIndex: number, salt: number): number {
  let h =
    (seed ^
      Math.imul((wordIndex + 1) | 0, 0x9e3779b1) ^
      Math.imul((salt + 1) | 0, 0x85ebca6b)) >>>
    0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function stripPunctuation(raw: string): string {
  return raw.replace(/^[^\p{L}\p{N}%×]+|[^\p{L}\p{N}%×]+$/gu, '');
}

export function isMeaningfulWord(raw: string): boolean {
  const stripped = stripPunctuation(raw);
  if (!stripped) return false;
  if (!/[\p{L}\p{N}]/u.test(stripped)) return false;
  // Lone letter
  if (/^\p{L}$/u.test(stripped)) return false;
  const lower = stripped.toLowerCase();
  if (FILLER_WORDS.has(lower)) return false;
  return true;
}

const NUMBER_RE = /^~?\d+(?:[.,]\d+)?$/;
const SEPARATE_METRIC_RE = /^(?:bleu|accuracy|f1|params|parameters|gpus?|days?|hours?|%|x|×)$/i;
const ATTACHED_METRIC_RE = /^~?\d+(?:[.,]\d+)?(%|x|×)$/i;

export interface WordAnalysis {
  stripped: string;
  meaningful: boolean;
  keyResultRole: 'none' | 'num' | 'unit' | 'attached';
  keyResultPartner: number | null;
  isModelName: boolean;
}

function isNameLikeWord(word: string): boolean {
  if (word.length < 2 || MODEL_IGNORE.has(word)) return false;
  const capitals = (word.match(/[A-Z]/g) ?? []).length;
  const hasDigit = /\d/.test(word);
  if (capitals >= 2) return true;
  if (capitals >= 1 && hasDigit) return true;
  return false;
}

export function detectModelName(
  title: string,
  paragraphs: string[]
): string | null {
  const scores = new Map<string, number>();
  const addScore = (candidate: string, pts: number) => {
    const clean = stripPunctuation(candidate);
    if (!clean || clean.length < 2) return;
    if (MODEL_IGNORE.has(clean)) return;
    if (/^\d+$/.test(clean)) return;
    scores.set(clean, (scores.get(clean) ?? 0) + pts);
  };

  // 1. Score title
  const colonIdx = title.indexOf(':');
  const titleWords = title.split(/\s+/);
  let charPos = 0;
  for (const raw of titleWords) {
    const clean = stripPunctuation(raw);
    const beforeColon = colonIdx !== -1 && charPos < colonIdx;
    if (isNameLikeWord(clean)) {
      addScore(clean, beforeColon ? 6 : 2);
    }
    charPos += raw.length + 1;
  }

  // 2. Score text patterns
  const introduceRe =
    /\bwe\s+(?:propose|introduce|present)\b([^.!?;]{0,100})/gi;
  const calledRe =
    /\b(?:called|named|dubbed)\s+(?:the\s+)?([A-Z][A-Za-z0-9-]{1,})/g;

  for (const para of paragraphs) {
    let m: RegExpExecArray | null;
    introduceRe.lastIndex = 0;
    while ((m = introduceRe.exec(para)) !== null) {
      const clause = m[1];
      const capWords = clause.match(/\b([A-Z][A-Za-z0-9-]{1,})\b/g) ?? [];
      for (const cw of capWords) {
        if (!MODEL_IGNORE.has(cw)) {
          addScore(cw, 3);
        }
      }
    }

    calledRe.lastIndex = 0;
    while ((m = calledRe.exec(para)) !== null) {
      const cw = m[1];
      if (!MODEL_IGNORE.has(cw)) {
        addScore(cw, 3);
      }
    }
  }

  let bestName: string | null = null;
  let bestScore = 0;
  for (const [name, score] of scores.entries()) {
    if (score > bestScore) {
      bestScore = score;
      bestName = name;
    }
  }
  return bestScore > 0 ? bestName : null;
}

export function analyzeWords(
  words: Array<{ text: string; paraId: number }>,
  title: string,
  paragraphs: string[]
): { modelName: string | null; items: WordAnalysis[] } {
  const modelName = detectModelName(title, paragraphs);

  const items: WordAnalysis[] = words.map((w) => {
    const stripped = stripPunctuation(w.text);
    const attached = ATTACHED_METRIC_RE.test(stripped);
    return {
      stripped,
      meaningful: isMeaningfulWord(w.text),
      keyResultRole: attached ? 'attached' : 'none',
      keyResultPartner: null,
      isModelName: modelName !== null && stripped === modelName,
    };
  });

  // Pair number + metric in same paragraph
  for (let i = 0; i < items.length - 1; i++) {
    if (words[i].paraId !== words[i + 1].paraId) continue;
    const cur = items[i].stripped;
    const next = items[i + 1].stripped;
    if (NUMBER_RE.test(cur) && SEPARATE_METRIC_RE.test(next)) {
      items[i].keyResultRole = 'num';
      items[i].keyResultPartner = i + 1;
      items[i + 1].keyResultRole = 'unit';
      items[i + 1].keyResultPartner = i;
    }
  }

  return { modelName, items };
}
