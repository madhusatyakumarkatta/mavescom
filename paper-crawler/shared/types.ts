export type Inline =
  | { t: 'text'; v: string; b?: true; i?: true; s?: 'sup' | 'sub' }
  | { t: 'cite'; v: string }
  | { t: 'math'; mathml: string; tex: string };

export type Block =
  | { kind: 'p'; inlines: Inline[] }
  | { kind: 'eq'; mathml: string; tex: string };

export interface Section {
  id: string;
  number: string | null;
  heading: string;
  level: 1 | 2 | 3;
  blocks: Block[];
}

export interface Paper {
  id: string;
  title: string;
  authors: string[];
  published: string | null;
  absUrl: string;
  license: { name: string; url: string | null } | null;
  source: 'arxiv-html' | 'ar5iv' | 'abstract-only';
  notices: Block[];
  abstract: Block[];
  sections: Section[];
  parserVersion: number;
}

export type ApiErrorCode = 'bad_id' | 'not_found' | 'arxiv_down' | 'internal';

export interface ApiErrorResponse {
  error: ApiErrorCode;
  message: string;
}
