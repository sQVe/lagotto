import { splitLines } from './paragraphs.ts';

export interface Snapshot {
  base: string;
  after: string;
  pages: number[];
  oldPages: number[];
  edits: Map<number, number>;
  oldEdits: Map<number, number>;
  whitespace: Set<number>;
}

const unsupported = () => new Error('Use source for this document');

const applyLines = (
  lines: string[],
  before: string[],
  output: string[],
  pages: number[],
  oldPages: number[],
  page: number,
) => {
  let ending: boolean | undefined;
  let previous = '';

  for (const line of lines) {
    const marker = line.charAt(0);

    if (marker === '\\') {
      if (previous !== '-') {
        ending = false;
      }

      continue;
    }

    if (!line) {
      continue;
    }

    if (marker === ' ' || marker === '-') {
      if (before[oldPages.length] !== line.slice(1)) {
        throw unsupported();
      }

      oldPages.push(page);
    }

    if (marker === ' ' || marker === '+') {
      output.push(line.slice(1));
      pages.push(page);
      ending = true;
    }

    previous = marker;
  }

  return ending;
};

const hunk = (patch: string, size: number) => {
  const lines = patch.split('\n');
  const start = lines.findIndex((line) => line.startsWith('@@ '));
  const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)/u.exec(lines[start] ?? '');

  if (!match) {
    throw unsupported();
  }

  const left = Number(match[1]) - (match[2] === '0' ? 0 : 1);

  if (left > size) {
    throw unsupported();
  }

  return { left, body: lines.slice(start + 1) };
};

export const reconstruct = (base: string, patches: string[]): Snapshot => {
  const before = splitLines(base);
  const output: string[] = [];
  const pages: number[] = [];
  const oldPages: number[] = [];
  const oldEdits = new Map<number, number>();
  const edits = new Map<number, number>();
  const whitespace = new Set<number>();
  let cursor = 0;
  let ending = base.endsWith('\n');

  const keep = (page: number) => {
    oldPages.push(page);
    pages.push(page);
    output.push(before[cursor++] ?? '');
  };

  for (const [page, patch] of patches.entries()) {
    const { left, body } = hunk(patch, before.length);

    for (let i = cursor; i < left; i++) {
      keep(Math.max(0, page - 1));
    }

    const changed = body.findIndex((line) => line.startsWith('+') || line.startsWith('-'));

    if (changed !== -1) {
      edits.set(page, output.length + changed);
      oldEdits.set(page, cursor + changed);
    }

    if (body.some((line) => /^[+-][ \t]+$/u.test(line))) {
      whitespace.add(page);
    }

    ending = applyLines(body, before, output, pages, oldPages, page) ?? ending;
    cursor = oldPages.length;
  }

  if (cursor < before.length) {
    ending = base.endsWith('\n');
  }

  for (let i = cursor; i < before.length; i++) {
    keep(Math.max(0, patches.length - 1));
  }

  const newline = ending && output.length > 0;
  const after = output.join('\n') + (newline ? '\n' : '');

  return { base, after, pages, oldPages, edits, oldEdits, whitespace };
};
