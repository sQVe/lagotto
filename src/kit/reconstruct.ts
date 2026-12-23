import { linesFrom } from '../lineRanges.ts';
import type { Lines } from '../lineRanges.ts';
import { splitLines } from './paragraphs.ts';

export interface Snapshot {
  base: string;
  after: string;
  pages: number[];
  oldPages: number[];
  edits: Map<number, number>;
  oldEdits: Map<number, number>;
  whitespace: Set<number>;
  editPages: number[];
  /** The changed lines of each version. */
  changed: Lines;
}

const unsupported = () => new Error('Use source for this document');

const hunk = (patch: string, size: number) => {
  const lines = splitLines(patch);
  const start = lines.findIndex((line) => line.startsWith('@@ '));
  const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u.exec(lines[start] ?? '');

  if (!match) {
    throw unsupported();
  }

  const left = Number(match[1]) - (match[2] === '0' ? 0 : 1);

  const right = Number(match[3]) - (match[4] === '0' ? 0 : 1);
  const oldEnd = left + Number(match[2] ?? 1);
  const newEnd = right + Number(match[4] ?? 1);

  if (oldEnd > size) {
    throw unsupported();
  }

  return { left, right, oldEnd, newEnd, body: lines.slice(start + 1) };
};

export const reconstruct = (base: string, patches: string[]): Snapshot => {
  const before = splitLines(base);
  const output: string[] = [];
  const pages: number[] = [];
  const oldPages: number[] = [];
  const oldEdits = new Map<number, number>();
  const edits = new Map<number, number>();
  const whitespace = new Set<number>();
  const editPages: number[] = [];
  const removed: number[] = [];
  const added: number[] = [];
  let cursor = 0;
  let ending = base.endsWith('\n');

  const keep = (page: number) => {
    oldPages.push(page);
    pages.push(page);
    output.push(before[cursor++] ?? '');
    ending = cursor < before.length || base.endsWith('\n');
  };

  const anchored = new Set<string>();

  const recordEdit = (line: string, page: number, continuing: boolean) => {
    if (!continuing) {
      anchored.clear();
      oldEdits.set(editPages.length, oldPages.length);
      edits.set(editPages.length, output.length);
      editPages.push(page);
    }

    const id = editPages.length - 1;
    const marker = line.charAt(0);
    const removal = marker === '-';
    const positions = removal ? oldEdits : edits;
    const position = removal ? oldPages.length : output.length;

    // A paragraph addition or removal often starts with a blank separator.
    if (line.length > 1 && !anchored.has(marker)) {
      positions.set(id, position);
      anchored.add(marker);
    }

    (removal ? removed : added).push(position + 1);

    if (/^[+-][ \t]+$/u.test(line)) {
      whitespace.add(id);
    }
  };

  const apply = (body: string[], page: number) => {
    let previous = '';
    let editing = false;

    for (const line of body) {
      const marker = line.charAt(0);

      if (marker === '\\') {
        if (previous !== '-') {
          ending = false;
        }

        continue;
      }

      if (![' ', '+', '-'].includes(marker)) {
        throw unsupported();
      }

      if (marker === ' ') {
        editing = false;
      } else {
        recordEdit(line, page, editing);
        editing = true;
      }

      if (marker !== '+') {
        if (before[oldPages.length] !== line.slice(1)) {
          throw unsupported();
        }

        oldPages.push(page);
      }

      if (marker !== '-') {
        output.push(line.slice(1));
        pages.push(page);
        ending = true;
      }

      previous = marker;
    }
  };

  for (const [page, patch] of patches.entries()) {
    const { left, right, oldEnd, newEnd, body } = hunk(patch, before.length);

    if (left < cursor || right !== output.length + left - cursor) {
      throw unsupported();
    }

    for (let i = cursor; i < left; i++) {
      keep(Math.max(0, page - 1));
    }

    apply(body, page);

    if (oldPages.length !== oldEnd || output.length !== newEnd) {
      throw unsupported();
    }

    cursor = oldPages.length;
  }

  for (let i = cursor; i < before.length; i++) {
    keep(Math.max(0, patches.length - 1));
  }

  const newline = ending && output.length > 0;
  const after = output.join('\n') + (newline ? '\n' : '');

  const changed = linesFrom(removed, added);

  return { base, after, pages, oldPages, edits, oldEdits, whitespace, editPages, changed };
};
