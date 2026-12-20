import type { AnyNode, Element } from 'domhandler';
import { isTag, isText } from 'domhandler';

const ALLOWED_MATHML_TAGS = new Set([
  'math',
  'mi',
  'mn',
  'mo',
  'ms',
  'mtext',
  'mspace',
  'mrow',
  'mfrac',
  'msqrt',
  'mroot',
  'mstyle',
  'merror',
  'mpadded',
  'mphantom',
  'mfenced',
  'menclose',
  'msub',
  'msup',
  'msubsup',
  'munder',
  'mover',
  'munderover',
  'mmultiscripts',
  'mprescripts',
  'none',
  'mtable',
  'mtr',
  'mtd',
  'mlabeledtr',
  'mglyph',
]);

const DROPPED_MATHML_TAGS = new Set([
  'annotation',
  'annotation-xml',
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'foreignobject',
]);

const ALLOWED_MATHML_ATTRS = new Set([
  'display',
  'mathvariant',
  'mathsize',
  'mathcolor',
  'mathbackground',
  'stretchy',
  'symmetric',
  'maxsize',
  'minsize',
  'largeop',
  'movablelimits',
  'accent',
  'accentunder',
  'lspace',
  'rspace',
  'fence',
  'separator',
  'form',
  'linethickness',
  'numalign',
  'denomalign',
  'bevelled',
  'notation',
  'width',
  'height',
  'depth',
  'columnalign',
  'rowalign',
  'columnspacing',
  'rowspacing',
  'columnlines',
  'rowlines',
  'frame',
  'framespacing',
  'equalrows',
  'equalcolumns',
  'rowspan',
  'columnspan',
  'scriptlevel',
  'displaystyle',
  'xmlns',
  'dir',
  'linebreak',
  'voffset',
  'align',
  'open',
  'close',
  'separators',
  'subscriptshift',
  'superscriptshift',
  'selection',
]);

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getTextContent(node: AnyNode): string {
  if (isText(node)) return node.data;
  if ('children' in node && Array.isArray(node.children)) {
    return node.children.map(getTextContent).join('');
  }
  return '';
}

function findTexAnnotation(node: AnyNode): string | null {
  if (!isTag(node)) return null;
  const tag = node.name.toLowerCase();
  if (tag === 'annotation') {
    const enc = (node.attribs?.encoding ?? '').toLowerCase();
    if (!enc || enc.includes('tex')) {
      const txt = getTextContent(node).trim();
      if (txt) return txt;
    }
  }
  for (const child of node.children ?? []) {
    const found = findTexAnnotation(child);
    if (found) return found;
  }
  return null;
}

function serializeMathNodes(nodes: AnyNode[]): string {
  let out = '';
  for (const node of nodes) {
    if (isText(node)) {
      out += escapeHtml(node.data);
      continue;
    }
    if (!isTag(node)) continue;
    const tag = node.name.toLowerCase();
    if (DROPPED_MATHML_TAGS.has(tag)) continue;

    if (tag === 'semantics') {
      out += serializeMathNodes(node.children ?? []);
      continue;
    }

    if (!ALLOWED_MATHML_TAGS.has(tag)) {
      continue;
    }

    let attrs = '';
    if (node.attribs) {
      for (const [rawKey, rawVal] of Object.entries(node.attribs)) {
        const key = rawKey.toLowerCase();
        if (!ALLOWED_MATHML_ATTRS.has(key)) continue;
        if (typeof rawVal !== 'string') continue;
        if (/^\s*(javascript|data|vbscript):/i.test(rawVal)) continue;
        attrs += ` ${key}="${escapeHtml(rawVal)}"`;
      }
    }

    const inner = serializeMathNodes(node.children ?? []);
    out += `<${tag}${attrs}>${inner}</${tag}>`;
  }
  return out;
}

export interface SanitizedMath {
  mathml: string;
  tex: string;
}

export function sanitizeMathElement(
  el: Element,
  forceDisplay?: 'inline' | 'block'
): SanitizedMath {
  const texFromAttr = (el.attribs?.alttext ?? '').trim();
  const texFromAnnotation = findTexAnnotation(el) ?? '';
  const tex = texFromAttr || texFromAnnotation || getTextContent(el).replace(/\s+/g, ' ').trim();

  let attrs = ' xmlns="http://www.w3.org/1998/Math/MathML"';
  const display = forceDisplay ?? (el.attribs?.display === 'block' ? 'block' : 'inline');
  attrs += ` display="${display}"`;

  if (el.attribs) {
    for (const [rawKey, rawVal] of Object.entries(el.attribs)) {
      const key = rawKey.toLowerCase();
      if (key === 'xmlns' || key === 'display') continue;
      if (!ALLOWED_MATHML_ATTRS.has(key)) continue;
      if (typeof rawVal !== 'string') continue;
      if (/^\s*(javascript|data|vbscript):/i.test(rawVal)) continue;
      attrs += ` ${key}="${escapeHtml(rawVal)}"`;
    }
  }

  const inner = serializeMathNodes(el.children ?? []);
  return {
    mathml: `<math${attrs}>${inner}</math>`,
    tex,
  };
}

export function mergeDisplayMathElements(elements: Element[]): SanitizedMath {
  if (elements.length === 0) {
    return {
      mathml: '<math xmlns="http://www.w3.org/1998/Math/MathML" display="block"></math>',
      tex: '',
    };
  }
  if (elements.length === 1) {
    return sanitizeMathElement(elements[0], 'block');
  }

  const parts: string[] = [];
  const texParts: string[] = [];
  for (const el of elements) {
    const { tex } = sanitizeMathElement(el, 'block');
    if (tex) texParts.push(tex);
    const inner = serializeMathNodes(el.children ?? []);
    if (inner) parts.push(`<mrow>${inner}</mrow>`);
  }

  return {
    mathml: `<math xmlns="http://www.w3.org/1998/Math/MathML" display="block"><mrow>${parts.join('<mspace width="0.5em"></mspace>')}</mrow></math>`,
    tex: texParts.join(' '),
  };
}
