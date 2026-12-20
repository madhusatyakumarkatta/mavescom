import React, { useMemo } from 'react';
import type { Block, Inline, Paper } from '../../shared/types';

interface PaperViewProps {
  paper: Paper;
  sheetRef: React.RefObject<HTMLElement | null>;
}

type FlatToken =
  | { kind: 'space'; key: string }
  | {
      kind: 'word';
      key: string;
      text: string;
      wordIndex: number;
      b?: true;
      i?: true;
      s?: 'sup' | 'sub';
    }
  | { kind: 'cite'; key: string; text: string }
  | { kind: 'math'; key: string; mathml: string };

type RenderSegment =
  | { kind: 'space'; key: string }
  | { kind: 'token'; token: Exclude<FlatToken, { kind: 'space' }> }
  | { kind: 'nobreak'; key: string; tokens: Array<Exclude<FlatToken, { kind: 'space' }>> };

function tokenizeInlines(
  inlines: Inline[],
  counter: { value: number },
  keyPrefix: string
): RenderSegment[] {
  const flat: FlatToken[] = [];
  let tokenIdx = 0;

  for (const inline of inlines) {
    if (inline.t === 'cite') {
      flat.push({ kind: 'cite', key: `${keyPrefix}-c-${tokenIdx++}`, text: inline.v });
      continue;
    }
    if (inline.t === 'math') {
      flat.push({ kind: 'math', key: `${keyPrefix}-m-${tokenIdx++}`, mathml: inline.mathml });
      continue;
    }

    const parts = inline.v.split(/(\s+)/);
    for (const part of parts) {
      if (!part) continue;
      if (/^\s+$/.test(part)) {
        flat.push({ kind: 'space', key: `${keyPrefix}-s-${tokenIdx++}` });
      } else {
        const wordIndex = counter.value++;
        flat.push({
          kind: 'word',
          key: `${keyPrefix}-w-${wordIndex}`,
          text: part,
          wordIndex,
          b: inline.b,
          i: inline.i,
          s: inline.s,
        });
      }
    }
  }

  // Group contiguous non-space tokens that contain math into a non-breaking cluster
  const segments: RenderSegment[] = [];
  let cluster: Array<Exclude<FlatToken, { kind: 'space' }>> = [];

  const flushCluster = () => {
    if (cluster.length === 0) return;
    const hasMath = cluster.some((t) => t.kind === 'math');
    if (hasMath && cluster.length > 1) {
      segments.push({
        kind: 'nobreak',
        key: `${keyPrefix}-nb-${cluster[0].key}`,
        tokens: cluster,
      });
    } else {
      for (const tok of cluster) {
        segments.push({ kind: 'token', token: tok });
      }
    }
    cluster = [];
  };

  for (const item of flat) {
    if (item.kind === 'space') {
      flushCluster();
      segments.push(item);
    } else {
      cluster.push(item);
    }
  }
  flushCluster();

  return segments;
}

function renderToken(tok: Exclude<FlatToken, { kind: 'space' }>): React.ReactNode {
  if (tok.kind === 'cite') {
    return (
      <span key={tok.key} className="cite">
        {tok.text}
      </span>
    );
  }
  if (tok.kind === 'math') {
    return (
      <span
        key={tok.key}
        className="paper-math"
        dangerouslySetInnerHTML={{ __html: tok.mathml }}
      />
    );
  }

  let content: React.ReactNode = tok.text;
  if (tok.s === 'sup') content = <sup className="sup-text">{content}</sup>;
  else if (tok.s === 'sub') content = <sub className="sub-text">{content}</sub>;
  if (tok.i) content = <em>{content}</em>;
  if (tok.b) content = <strong>{content}</strong>;

  return (
    <span key={tok.key} className="w" data-i={tok.wordIndex}>
      {content}
    </span>
  );
}

function renderSegments(segments: RenderSegment[]): React.ReactNode[] {
  return segments.map((seg) => {
    if (seg.kind === 'space') {
      return <React.Fragment key={seg.key}> </React.Fragment>;
    }
    if (seg.kind === 'nobreak') {
      return (
        <span key={seg.key} className="no-break">
          {seg.tokens.map(renderToken)}
        </span>
      );
    }
    return renderToken(seg.token);
  });
}

function sourceLabel(source: Paper['source']): string {
  switch (source) {
    case 'arxiv-html':
      return 'text from arXiv HTML';
    case 'ar5iv':
      return 'text from ar5iv';
    case 'abstract-only':
      return 'text from arXiv abstract';
  }
}

export const PaperView: React.FC<PaperViewProps> = React.memo(
  ({ paper, sheetRef }) => {
    const rendered = useMemo(() => {
      const wordCounter = { value: 0 };
      let paraCounter = 0;

      const authorInlines: Inline[] = [];
      paper.authors.forEach((author, idx) => {
        if (idx > 0) {
          authorInlines.push({ t: 'text', v: ', ' });
        }
        authorInlines.push({ t: 'text', v: author });
      });
      const authorParaId = paraCounter++;
      const authorSegments = tokenizeInlines(authorInlines, wordCounter, 'auth');

      const renderBlock = (block: Block, keyPrefix: string) => {
        if (block.kind === 'eq') {
          return (
            <div
              key={`${keyPrefix}-eq`}
              className="paper-eq"
              data-crawl-block="eq"
              dangerouslySetInnerHTML={{ __html: block.mathml }}
            />
          );
        }
        const pId = paraCounter++;
        const segs = tokenizeInlines(block.inlines, wordCounter, keyPrefix);
        return (
          <p key={`${keyPrefix}-p-${pId}`} className="paper-p" data-crawl-block="p" data-para-id={pId}>
            {renderSegments(segs)}
          </p>
        );
      };

      const noticeNodes = paper.notices.map((b, i) => renderBlock(b, `notice-${i}`));
      const abstractNodes = paper.abstract.map((b, i) => renderBlock(b, `abs-${i}`));
      const sectionNodes = paper.sections.map((sec, sIdx) => (
        <section key={`${sec.id}-${sIdx}`}>
          <h2 id={sec.id} className={`section-chip level-${sec.level}`}>
            {sec.number ? `${sec.number} ` : ''}
            {sec.heading}
          </h2>
          {sec.blocks.map((b, bIdx) => renderBlock(b, `sec-${sIdx}-${bIdx}`))}
        </section>
      ));

      return {
        authorParaId,
        authorSegments,
        noticeNodes,
        abstractNodes,
        sectionNodes,
      };
    }, [paper]);

    return (
      <article ref={sheetRef} className="paper-sheet" data-paper-id={paper.id}>
        <h1 className="paper-title">{paper.title}</h1>

        {paper.authors.length > 0 && (
          <p
            className="paper-authors"
            data-crawl-block="p"
            data-para-id={rendered.authorParaId}
          >
            {renderSegments(rendered.authorSegments)}
          </p>
        )}

        <div className="paper-meta-line">
          <span>arXiv:{paper.id}</span>
          {paper.published && (
            <>
              <span>·</span>
              <span className="paper-date-box">{paper.published}</span>
            </>
          )}
        </div>

        {rendered.noticeNodes.length > 0 && (
          <div className="paper-notices">{rendered.noticeNodes}</div>
        )}

        {rendered.abstractNodes.length > 0 && (
          <section>
            <h2 className="section-chip level-1">Abstract</h2>
            {rendered.abstractNodes}
          </section>
        )}

        {rendered.sectionNodes}

        <footer className="paper-footer">
          <a href={paper.absUrl} target="_blank" rel="noreferrer">
            {paper.absUrl}
          </a>
          <span>·</span>
          <span>{sourceLabel(paper.source)}</span>
          {paper.license && (
            <>
              <span>·</span>
              <span>
                license:{' '}
                {paper.license.url ? (
                  <a href={paper.license.url} target="_blank" rel="noreferrer">
                    {paper.license.name}
                  </a>
                ) : (
                  paper.license.name
                )}
              </span>
            </>
          )}
        </footer>
      </article>
    );
  },
  (prev, next) => prev.paper === next.paper
);
