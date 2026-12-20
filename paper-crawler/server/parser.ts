import * as cheerio from 'cheerio';
import type { AnyNode, Element } from 'domhandler';
import { isTag, isText } from 'domhandler';
import type { Block, Inline, Paper, Section } from '../shared/types.js';
import { mergeDisplayMathElements, sanitizeMathElement } from './mathml.js';

export const PARSER_VERSION = 2;

interface TextStyle {
  b?: true;
  i?: true;
  s?: 'sup' | 'sub';
}

function hasClass(el: Element, cls: string): boolean {
  const c = el.attribs?.class;
  if (!c) return false;
  return c.split(/\s+/).includes(cls);
}

function hasAnyClass(el: Element, classes: string[]): boolean {
  const c = el.attribs?.class;
  if (!c) return false;
  const set = new Set(c.split(/\s+/));
  return classes.some((cls) => set.has(cls));
}

function isDroppedElement(el: Element): boolean {
  const tag = el.name.toLowerCase();
  if (
    tag === 'script' ||
    tag === 'style' ||
    tag === 'nav' ||
    tag === 'header' ||
    tag === 'footer' ||
    tag === 'noscript' ||
    tag === 'iframe' ||
    tag === 'svg' ||
    tag === 'img' ||
    tag === 'canvas'
  ) {
    return true;
  }
  if (
    hasAnyClass(el, [
      'ltx_figure',
      'ltx_float',
      'ltx_bibliography',
      'ltx_ERROR',
      'ltx_error',
      'ltx_page_navbar',
      'ltx_page_header',
      'ltx_page_footer',
      'ltx_page_logo',
      'ltx_TOC',
      'ar5iv-footer',
      'ltx_note_outer',
      'ltx_footnote',
    ])
  ) {
    return true;
  }
  if (hasClass(el, 'ltx_table') && !hasClass(el, 'ltx_equation') && !hasClass(el, 'ltx_equationgroup')) {
    return true;
  }
  if (el.attribs?.id === 'license-tr' || el.attribs?.id === 'bib') {
    return true;
  }
  if (hasClass(el, 'ltx_note')) {
    const role = (el.attribs?.role ?? '').toLowerCase();
    if (role.includes('footnote') || hasClass(el, 'ltx_role_footnote')) {
      return true;
    }
    // Body footnotes inside paragraphs
    if (el.children?.some((c) => isTag(c) && hasClass(c, 'ltx_note_outer'))) {
      return true;
    }
  }
  return false;
}

function isDisplayEquationEl(el: Element): boolean {
  const tag = el.name.toLowerCase();
  if (hasAnyClass(el, ['ltx_equation', 'ltx_equationgroup', 'ltx_eqn_table'])) {
    return true;
  }
  if (tag === 'math' && el.attribs?.display === 'block') {
    return true;
  }
  return false;
}

function collectText(node: AnyNode): string {
  if (isText(node)) return node.data;
  if (!isTag(node)) return '';
  if (node.name.toLowerCase() === 'br') return ' ';
  if (isDroppedElement(node)) return '';
  return (node.children ?? []).map(collectText).join('');
}

function cleanText(str: string): string {
  return str.replace(/\s+/g, ' ').trim();
}

function normalizeInlines(raw: Inline[]): Inline[] {
  const merged: Inline[] = [];
  for (const item of raw) {
    if (item.t === 'text') {
      const collapsed = item.v.replace(/\s+/g, ' ');
      if (!collapsed) continue;
      const prev = merged[merged.length - 1];
      if (
        prev &&
        prev.t === 'text' &&
        prev.b === item.b &&
        prev.i === item.i &&
        prev.s === item.s
      ) {
        prev.v = (prev.v + collapsed).replace(/\s+/g, ' ');
      } else {
        const copy: Inline = { t: 'text', v: collapsed };
        if (item.b) copy.b = true;
        if (item.i) copy.i = true;
        if (item.s) copy.s = item.s;
        merged.push(copy);
      }
    } else {
      merged.push(item);
    }
  }

  // Trim leading whitespace
  while (merged.length > 0 && merged[0].t === 'text') {
    merged[0].v = merged[0].v.replace(/^\s+/, '');
    if (!merged[0].v) {
      merged.shift();
    } else {
      break;
    }
  }

  // Trim trailing whitespace
  while (merged.length > 0) {
    const last = merged[merged.length - 1];
    if (last.t !== 'text') break;
    last.v = last.v.replace(/\s+$/, '');
    if (!last.v) {
      merged.pop();
    } else {
      break;
    }
  }

  return merged;
}

function findDirectOrNestedMath(node: AnyNode): Element[] {
  const out: Element[] = [];
  if (!isTag(node)) return out;
  if (node.name.toLowerCase() === 'math') {
    out.push(node);
    return out;
  }
  for (const child of node.children ?? []) {
    out.push(...findDirectOrNestedMath(child));
  }
  return out;
}

function extractEquationBlocks(el: Element): Block[] {
  const tag = el.name.toLowerCase();
  if (tag === 'math') {
    const { mathml, tex } = sanitizeMathElement(el, 'block');
    return [{ kind: 'eq', mathml, tex }];
  }

  // Equation table or group: one block per equation row
  const blocks: Block[] = [];
  const rows: Element[] = [];

  function collectRows(n: Element): void {
    if (n.name.toLowerCase() === 'tr' || hasClass(n, 'ltx_eqn_row')) {
      rows.push(n);
      return;
    }
    for (const child of n.children ?? []) {
      if (isTag(child) && !isDroppedElement(child)) {
        collectRows(child);
      }
    }
  }

  collectRows(el);

  if (rows.length > 0) {
    for (const row of rows) {
      const mathEls: Element[] = [];
      for (const child of row.children ?? []) {
        if (!isTag(child)) continue;
        if (hasClass(child, 'ltx_eqn_eqno')) continue;
        mathEls.push(...findDirectOrNestedMath(child));
      }
      if (mathEls.length > 0) {
        const { mathml, tex } = mergeDisplayMathElements(mathEls);
        blocks.push({ kind: 'eq', mathml, tex });
      }
    }
  } else {
    const mathEls = findDirectOrNestedMath(el);
    if (mathEls.length > 0) {
      const { mathml, tex } = mergeDisplayMathElements(mathEls);
      blocks.push({ kind: 'eq', mathml, tex });
    }
  }

  return blocks;
}

function extractBlocksWithInlineSplitting(
  nodes: AnyNode[],
  style: TextStyle = {}
): Block[] {
  const blocks: Block[] = [];
  let currentInlines: Inline[] = [];

  const flushParagraph = () => {
    const norm = normalizeInlines(currentInlines);
    if (norm.length > 0) {
      blocks.push({ kind: 'p', inlines: norm });
    }
    currentInlines = [];
  };

  function walk(node: AnyNode, curStyle: TextStyle): void {
    if (isText(node)) {
      currentInlines.push({ t: 'text', v: node.data, ...curStyle });
      return;
    }
    if (!isTag(node)) return;
    if (isDroppedElement(node)) return;

    const tag = node.name.toLowerCase();

    if (tag === 'br') {
      currentInlines.push({ t: 'text', v: ' ', ...curStyle });
      return;
    }

    if (isDisplayEquationEl(node)) {
      flushParagraph();
      blocks.push(...extractEquationBlocks(node));
      return;
    }

    if (hasClass(node, 'ltx_cite')) {
      const citeText = cleanText(collectText(node));
      if (citeText) {
        currentInlines.push({ t: 'cite', v: citeText });
      }
      return;
    }

    if (tag === 'math') {
      const { mathml, tex } = sanitizeMathElement(node, 'inline');
      currentInlines.push({ t: 'math', mathml, tex });
      return;
    }

    const nextStyle: TextStyle = { ...curStyle };
    if (tag === 'b' || tag === 'strong' || hasClass(node, 'ltx_font_bold')) {
      nextStyle.b = true;
    }
    if (
      tag === 'i' ||
      tag === 'em' ||
      hasClass(node, 'ltx_font_italic') ||
      hasClass(node, 'ltx_font_slanted')
    ) {
      nextStyle.i = true;
    }
    if (tag === 'sup') {
      nextStyle.s = 'sup';
    } else if (tag === 'sub') {
      nextStyle.s = 'sub';
    }

    for (const child of node.children ?? []) {
      walk(child, nextStyle);
    }
  }

  for (const n of nodes) {
    walk(n, style);
  }
  flushParagraph();
  return blocks;
}

function prependBoldPrefix(blocks: Block[], prefix: string): Block[] {
  const trimmed = cleanText(prefix);
  if (!trimmed) return blocks;
  const formatted = /[.!?:]$/.test(trimmed) ? `${trimmed} ` : `${trimmed}. `;
  const prefixInline: Inline = { t: 'text', v: formatted, b: true };

  if (blocks.length > 0 && blocks[0].kind === 'p') {
    const first = blocks[0];
    const updated = normalizeInlines([prefixInline, ...first.inlines]);
    return [{ kind: 'p', inlines: updated }, ...blocks.slice(1)];
  }
  return [{ kind: 'p', inlines: [prefixInline] }, ...blocks];
}

function extractBlocksFromContainer(container: Element): Block[] {
  const blocks: Block[] = [];

  for (const child of container.children ?? []) {
    if (!isTag(child)) continue;
    if (isDroppedElement(child)) continue;
    if (
      hasAnyClass(child, [
        'ltx_section',
        'ltx_subsection',
        'ltx_subsubsection',
        'ltx_appendix',
        'ltx_acknowledgements',
      ])
    ) {
      continue;
    }

    const tag = child.name.toLowerCase();

    // Skip section titles
    if (
      hasAnyClass(child, [
        'ltx_title_section',
        'ltx_title_subsection',
        'ltx_title_subsubsection',
        'ltx_title_appendix',
        'ltx_title_abstract',
        'ltx_title_acknowledgements',
      ])
    ) {
      continue;
    }

    if (isDisplayEquationEl(child)) {
      blocks.push(...extractEquationBlocks(child));
      continue;
    }

    if (tag === 'p' || hasClass(child, 'ltx_p')) {
      blocks.push(...extractBlocksWithInlineSplitting(child.children ?? []));
      continue;
    }

    if (hasAnyClass(child, ['ltx_paragraph', 'ltx_subparagraph'])) {
      let runinTitle = '';
      const innerBlocks: Block[] = [];
      for (const grand of child.children ?? []) {
        if (!isTag(grand) || isDroppedElement(grand)) continue;
        if (hasAnyClass(grand, ['ltx_title_paragraph', 'ltx_title_subparagraph', 'ltx_title'])) {
          if (!runinTitle) {
            runinTitle = cleanText(collectText(grand));
          }
          continue;
        }
        if (grand.name.toLowerCase() === 'p' || hasClass(grand, 'ltx_p')) {
          innerBlocks.push(...extractBlocksWithInlineSplitting(grand.children ?? []));
        } else {
          innerBlocks.push(...extractBlocksFromContainer(grand));
        }
      }
      blocks.push(...prependBoldPrefix(innerBlocks, runinTitle));
      continue;
    }

    if (hasAnyClass(child, ['ltx_theorem', 'ltx_proof'])) {
      let thmTitle = '';
      const innerBlocks: Block[] = [];
      for (const grand of child.children ?? []) {
        if (!isTag(grand) || isDroppedElement(grand)) continue;
        if (hasAnyClass(grand, ['ltx_title_theorem', 'ltx_title_proof', 'ltx_title'])) {
          if (!thmTitle) {
            thmTitle = cleanText(collectText(grand));
          }
          continue;
        }
        if (grand.name.toLowerCase() === 'p' || hasClass(grand, 'ltx_p')) {
          innerBlocks.push(...extractBlocksWithInlineSplitting(grand.children ?? []));
        } else {
          innerBlocks.push(...extractBlocksFromContainer(grand));
        }
      }
      blocks.push(...prependBoldPrefix(innerBlocks, thmTitle));
      continue;
    }

    if (tag === 'ul' || tag === 'ol' || tag === 'dl' || hasAnyClass(child, ['ltx_itemize', 'ltx_enumerate', 'ltx_description'])) {
      for (const li of child.children ?? []) {
        if (!isTag(li) || isDroppedElement(li)) continue;
        const liTag = li.name.toLowerCase();
        if (liTag !== 'li' && liTag !== 'dt' && liTag !== 'dd' && !hasClass(li, 'ltx_item')) {
          continue;
        }
        let itemLabel = '';
        const itemChildren: AnyNode[] = [];
        for (const liChild of li.children ?? []) {
          if (isTag(liChild) && hasClass(liChild, 'ltx_tag')) {
            itemLabel = cleanText(collectText(liChild));
          } else {
            itemChildren.push(liChild);
          }
        }
        const itemBlocks = extractBlocksFromContainer(li);
        if (itemBlocks.length === 0) {
          itemBlocks.push(...extractBlocksWithInlineSplitting(itemChildren));
        }
        if (itemLabel && itemBlocks.length > 0 && itemBlocks[0].kind === 'p') {
          itemBlocks[0].inlines = normalizeInlines([
            { t: 'text', v: `${itemLabel} `, b: true },
            ...itemBlocks[0].inlines,
          ]);
        }
        blocks.push(...itemBlocks);
      }
      continue;
    }

    if (hasAnyClass(child, ['ltx_para', 'ltx_logical-block', 'ltx_quote', 'ltx_minipage', 'ltx_abstract'])) {
      blocks.push(...extractBlocksFromContainer(child));
      continue;
    }

    // Fallback for generic divs/spans containing inline content or paragraphs
    const hasBlockKids = (child.children ?? []).some(
      (c) =>
        isTag(c) &&
        (c.name.toLowerCase() === 'p' ||
          c.name.toLowerCase() === 'div' ||
          c.name.toLowerCase() === 'table' ||
          c.name.toLowerCase() === 'ul' ||
          c.name.toLowerCase() === 'ol' ||
          hasAnyClass(c, ['ltx_p', 'ltx_para', 'ltx_equation', 'ltx_equationgroup']))
    );
    if (hasBlockKids) {
      blocks.push(...extractBlocksFromContainer(child));
    } else if (tag === 'div' || tag === 'blockquote') {
      blocks.push(...extractBlocksWithInlineSplitting(child.children ?? []));
    }
  }

  return blocks;
}

function parseSectionHeading($: cheerio.CheerioAPI, secEl: Element): { number: string | null; heading: string } {
  const $sec = $(secEl);
  const $title = $sec
    .children('.ltx_title, h1, h2, h3, h4, h5, h6')
    .first();

  if ($title.length === 0) {
    return { number: null, heading: '' };
  }

  const $clone = $title.clone();
  $clone.find('.ltx_note, .ltx_ERROR, script, style').remove();

  const $tag = $clone.children('.ltx_tag').first();
  let number: string | null = null;
  if ($tag.length > 0) {
    const numText = cleanText($tag.text());
    number = numText || null;
    $tag.remove();
  }

  const heading = cleanText($clone.text());
  return { number, heading };
}

export interface AtomMetadata {
  title: string;
  authors: string[];
  published: string | null;
  absUrl: string;
  abstract: string;
}

export function extractLicenseFromCheerio(
  $: cheerio.CheerioAPI,
  selector: string
): { name: string; url: string | null } | null {
  const el = $(selector).first();
  if (el.length === 0) return null;

  const anchor = el.is('a') ? el : el.find('a[href]').first();
  const url = anchor.attr('href')?.trim() || null;
  const text = cleanText(el.text());
  const mapped = mapLicenseName(url, text);
  if (!mapped) return null;
  return { name: mapped, url };
}

export function mapLicenseName(url: string | null, rawText = ''): string | null {
  const target = (url ?? '').toLowerCase();
  if (target) {
    const ccMatch = /creativecommons\.org\/licenses\/(by(?:-nc)?(?:-nd|-sa)?)\/(\d+\.\d+)/i.exec(target);
    if (ccMatch) {
      return `CC ${ccMatch[1].toUpperCase()} ${ccMatch[2]}`;
    }
    const cc0Match = /creativecommons\.org\/publicdomain\/zero\/(\d+\.\d+)/i.exec(target);
    if (cc0Match) {
      return `CC0 ${cc0Match[1]}`;
    }
    if (
      target.includes('arxiv.org/licenses/nonexclusive-distrib') ||
      target.includes('arxiv.org/help/license')
    ) {
      return 'arXiv non-exclusive';
    }
    if (target.includes('arxiv.org/licenses/assumed')) {
      return 'arXiv assumed';
    }
  }
  const cleaned = cleanText(rawText).replace(/^license:\s*/i, '');
  if (cleaned) return cleaned;
  return null;
}

export function parseLatexMlHtml(
  html: string,
  meta: AtomMetadata,
  id: string,
  source: 'arxiv-html' | 'ar5iv',
  fallbackLicense: { name: string; url: string | null } | null
): Paper {
  const $ = cheerio.load(html);

  // Drop unwanted global noise before extracting
  $('.ltx_ERROR, .ltx_error, .ltx_page_navbar, .ltx_page_header, .ltx_page_footer, .ltx_TOC, .ar5iv-footer').remove();

  // License from #license-tr first, fallback otherwise
  const license = extractLicenseFromCheerio($, '#license-tr') ?? fallbackLicense;
  $('#license-tr').remove();

  // Title
  let title = meta.title;
  const $title = $('.ltx_title_document').first();
  if ($title.length > 0) {
    const $clone = $title.clone();
    $clone.find('.ltx_note, .ltx_tag, script, style').remove();
    $clone.find('br').replaceWith(' ');
    const parsedTitle = cleanText($clone.text());
    if (parsedTitle) title = parsedTitle;
  }

  // Authors
  const authors: string[] = [];
  $('.ltx_authors .ltx_personname').each((_, el) => {
    const $clone = $(el).clone();
    $clone.find('.ltx_note, .ltx_contact, .ltx_role_affiliation, .ltx_affiliation, sup, script, style').remove();
    $clone.find('br').replaceWith(' ');
    const name = cleanText($clone.text()).replace(/,\s*$/, '');
    if (name) authors.push(name);
  });
  const finalAuthors = authors.length > 0 ? authors : meta.authors;

  // Front-matter notices
  const notices: Block[] = [];
  const seenNotices = new Set<string>();
  const addNoticeBlock = (block: Block) => {
    if (block.kind !== 'p') return;
    const key = block.inlines.map((i) => (i.t === 'math' ? i.tex : i.v)).join('').trim();
    if (!key || seenNotices.has(key)) return;
    seenNotices.add(key);
    notices.push(block);
  };

  $('.ltx_titlepage .ltx_date, .ltx_titlepage .ltx_classification, .ltx_titlepage .ltx_keywords, .ltx_document > .ltx_dates, .ltx_document > .ltx_classification, .ltx_document > .ltx_keywords').each((_, el) => {
    for (const block of extractBlocksWithInlineSplitting((el as Element).children ?? [])) {
      addNoticeBlock(block);
    }
  });

  // Abstract
  const abstractBlocks: Block[] = [];
  const $abstract = $('.ltx_abstract').first();
  if ($abstract.length > 0) {
    const absEl = $abstract.get(0);
    if (absEl && isTag(absEl)) {
      abstractBlocks.push(...extractBlocksFromContainer(absEl));
    }
  }
  if (abstractBlocks.length === 0 && meta.abstract) {
    abstractBlocks.push({
      kind: 'p',
      inlines: [{ t: 'text', v: cleanText(meta.abstract) }],
    });
  }

  // Sections (level 1 to 3)
  const sections: Section[] = [];
  let sectionCounter = 0;

  function visitSection(secEl: Element, level: 1 | 2 | 3): void {
    if (hasAnyClass(secEl, ['ltx_bibliography', 'ltx_TOC'])) return;
    if (secEl.attribs?.id === 'bib') return;

    const { number, heading } = parseSectionHeading($, secEl);
    const blocks = extractBlocksFromContainer(secEl);
    sectionCounter += 1;
    const secId = secEl.attribs?.id || `sec-${sectionCounter}`;

    if (heading || blocks.length > 0) {
      sections.push({
        id: secId,
        number,
        heading: heading || 'Section',
        level,
        blocks,
      });
    }

    if (level < 3) {
      const nextLevel = (level + 1) as 2 | 3;
      for (const child of secEl.children ?? []) {
        if (!isTag(child)) continue;
        if (
          nextLevel === 2 &&
          hasClass(child, 'ltx_subsection')
        ) {
          visitSection(child, 2);
        } else if (
          nextLevel === 3 &&
          hasClass(child, 'ltx_subsubsection')
        ) {
          visitSection(child, 3);
        }
      }
    }
  }

  const $doc = $('.ltx_document').first();
  const docEl = $doc.get(0);
  if (docEl && isTag(docEl)) {
    for (const child of docEl.children ?? []) {
      if (!isTag(child)) continue;
      if (hasAnyClass(child, ['ltx_section', 'ltx_appendix', 'ltx_acknowledgements'])) {
        visitSection(child, 1);
      }
    }
    // Fallback if sections are nested inside a wrapper div
    if (sections.length === 0) {
      $('.ltx_document section.ltx_section, .ltx_document section.ltx_appendix').each((_, el) => {
        if (isTag(el)) visitSection(el, 1);
      });
    }
  }

  return {
    id,
    title,
    authors: finalAuthors,
    published: meta.published,
    absUrl: meta.absUrl,
    license,
    source,
    notices,
    abstract: abstractBlocks,
    sections,
    parserVersion: PARSER_VERSION,
  };
}
