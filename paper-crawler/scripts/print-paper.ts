import { getPaper } from '../server/arxiv.js';
import type { Block, Inline } from '../shared/types.js';

function inlineToText(inlines: Inline[]): string {
  return inlines
    .map((item) => {
      if (item.t === 'math') return item.tex ? `$${item.tex}$` : '[math]';
      return item.v;
    })
    .join('');
}

function blockToText(block: Block): string {
  if (block.kind === 'eq') {
    return block.tex ? `$$ ${block.tex} $$` : '[equation]';
  }
  return inlineToText(block.inlines);
}

async function main() {
  const args = process.argv.slice(2);
  let full = false;
  let refresh = false;
  let target: string | null = null;

  for (const arg of args) {
    if (arg === '--full') {
      full = true;
    } else if (arg === '--refresh') {
      refresh = true;
    } else if (!arg.startsWith('--') && !target) {
      target = arg;
    }
  }

  if (!target) {
    console.error('Usage: npm run print-paper -- <arxiv-id-or-url> [--full] [--refresh]');
    process.exit(1);
  }

  const paper = await getPaper(target, { refresh });

  console.log(`\n${paper.title}`);
  console.log(`arXiv:${paper.id}${paper.published ? ` (${paper.published})` : ''} [${paper.source}]`);
  console.log(`Authors: ${paper.authors.join(', ')}`);
  if (paper.license) {
    console.log(`License: ${paper.license.name}${paper.license.url ? ` (${paper.license.url})` : ''}`);
  }

  if (full) {
    if (paper.notices.length > 0) {
      console.log('\n--- Notices ---');
      for (const b of paper.notices) console.log(blockToText(b));
    }
    if (paper.abstract.length > 0) {
      console.log('\n--- Abstract ---');
      for (const b of paper.abstract) console.log(blockToText(b));
    }
  }

  console.log(`\nSections (${paper.sections.length}):`);
  for (const sec of paper.sections) {
    const indent = '  '.repeat(sec.level - 1);
    const label = sec.number ? `${sec.number} ${sec.heading}` : sec.heading;
    console.log(`${indent}${label} (${sec.blocks.length} blocks)`);
    if (full) {
      for (const b of sec.blocks) {
        console.log(`${indent}  ${blockToText(b)}`);
      }
      console.log('');
    }
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
