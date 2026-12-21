import { diffArrays, diffWordsWithSpace } from 'diff';

import { paragraphs, splitLines } from './paragraphs.ts';
import type { Paragraph, Part } from './paragraphs.ts';

export interface Row extends Paragraph {
  block?: 'ins' | 'del';
  changed: boolean;
  hidden: boolean;
  gap?: { first: number; last: number; trailing: boolean };
}

interface Snapshot {
  base: string;
  after: string;
  pages: number[];
  oldPages: number[];
  edits: Map<number, number>;
  oldEdits: Map<number, number>;
  whitespace: Set<number>;
}

interface WordChange {
  value: string;
  added: boolean;
  removed: boolean;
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

const prose = (row: Paragraph) => row.parts.map((part) => part.text).join('');

const spans = (row: Paragraph) => {
  let index = 0;
  let offset = 0;

  return (size: number, tag: string) => {
    let length = size;
    const result: Part[] = [];

    while (length > 0) {
      const part = row.parts[index];

      if (!part) {
        throw unsupported();
      }

      const text = part.text.slice(offset, offset + length);

      if (text) {
        result.push({ ...part, text, tag });
      }

      offset += text.length;
      length -= text.length;

      if (offset === part.text.length) {
        offset = 0;
        index++;
      }
    }

    return result;
  };
};

const resources = (row: Paragraph) => {
  const targets = row.parts.map((part) => part.resource).filter(Boolean);

  return JSON.stringify(targets);
};

const rewritten = (words: WordChange[]) => {
  let shared = 0;
  let edited = 0;

  for (const word of words) {
    const count = word.value.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;

    if (word.added || word.removed) {
      edited += count;
    } else {
      shared += count;
    }
  }

  // A shared word belongs to both revisions. Spaces and punctuation cannot anchor a phrase.
  return edited > 2 && edited > shared * 2;
};

const trackAttributes = (old: Part, current: Part[]) => {
  for (const part of current) {
    if (old.href !== undefined && part.href !== undefined && old.href !== part.href) {
      part.tooltip = 'Destination: ' + old.href + ' → ' + part.href;
    } else if (old.marks.join(',') !== part.marks.join(',')) {
      part.tooltip = 'Formatting changed';
    }
  }
};

const phrases = (old: Paragraph, next: Paragraph, words: WordChange[]) => {
  const parts: Part[] = [];
  const left = spans(old);
  const right = spans(next);
  let removed = 0;
  let added = 0;

  const flush = () => {
    parts.push(...left(removed, 'del'), ...right(added, 'ins'));
    removed = 0;
    added = 0;
  };

  for (const [index, word] of words.entries()) {
    const length = word.value.length;
    const following = words[index + 1];
    const between = following?.added === true || following?.removed === true;

    if (word.removed) {
      removed += length;
    } else if (word.added) {
      added += length;
    } else if (between && removed + added > 0 && /^ +$/u.test(word.value)) {
      removed += length;
      added += length;
    } else {
      flush();

      for (const previous of left(length, '')) {
        const current = right(previous.text.length, '');

        trackAttributes(previous, current);
        parts.push(...current);
      }
    }
  }

  flush();

  return parts;
};

const detail = (old: Paragraph, next: Paragraph) => {
  const before = prose(old);
  const after = prose(next);
  const words = diffWordsWithSpace(before, after, { maxEditLength: 512 });

  if (!words || rewritten(words)) {
    return undefined;
  }

  const parts = phrases(old, next, words);
  const comment = old.raw.includes('<!--') || next.raw.includes('<!--');

  const attributes =
    resources(old) !== resources(next) || parts.some((part) => part.tooltip !== undefined);

  const hidden = before === after || comment || attributes;
  const editPages = [...next.editPages, ...old.editPages];
  const page = editPages[0] ?? next.page;

  return { ...next, parts, changed: true, hidden, editPages, page };
};

const whole = (row: Paragraph, tag: 'ins' | 'del'): Row => ({
  block: tag,
  ...row,
  changed: true,
  hidden: row.style === 'metadata' || row.raw.includes('<!--'),
  parts: row.parts.map((part) => ({ ...part, tag })),
});

const adjacentMatch = (before: Paragraph | undefined, after: Paragraph | undefined) => {
  if (!before || !after || before.style !== after.style) {
    return undefined;
  }

  return detail(before, after);
};

const pair = (rows: Row[], removed: Paragraph[], added: Paragraph[]) => {
  for (const [index, row] of added.entries()) {
    const match = removed.findIndex((candidate) => candidate.style === row.style);

    for (const skipped of removed.splice(0, Math.max(0, match))) {
      rows.push(whole(skipped, 'del'));
    }

    const old = match === -1 ? undefined : removed.shift();

    if (!old) {
      rows.push(whole(row, 'ins'));

      continue;
    }

    const comparison = detail(old, row);

    if (comparison) {
      rows.push(comparison);
    } else if (adjacentMatch(old, added[index + 1])) {
      removed.unshift(old);
      rows.push(whole(row, 'ins'));
    } else {
      const following = adjacentMatch(removed[0], row);

      if (following) {
        removed.shift();
        rows.push(whole(old, 'del'), following);

        continue;
      }

      const insertion = whole(row, 'ins');

      if (resources(old) !== resources(row)) {
        insertion.hidden = true;
      }

      rows.push(whole(old, 'del'), insertion);
    }
  }
};

const markHidden = (rows: Row[], edits: Map<number, number>, whitespace: Set<number>) => {
  for (const [page, start] of edits) {
    const represented = rows.find((row) => row.changed && row.editPages.includes(page));

    if (represented) {
      if (whitespace.has(page)) {
        represented.hidden = true;
      }

      continue;
    }

    const at = rows.findIndex((row) => row.start >= start);
    const position = at === -1 ? rows.length : at;

    rows.splice(position, 0, {
      start,
      end: start + 1,
      style: 'metadata',
      editPages: [page],
      parts: [],
      page,
      raw: '',
      changed: true,
      hidden: true,
    });
  }
};

export const compareDocuments = ({
  base,
  after,
  pages,
  oldPages,
  edits,
  oldEdits,
  whitespace,
}: Snapshot): Row[] => {
  const before = paragraphs(base, oldPages, oldEdits);
  const next = paragraphs(after, pages, edits);

  const changes = diffArrays(before, next, {
    comparator: (a, b) => a.raw === b.raw && a.style === b.style,
    maxEditLength: 2048,
  });

  if (!changes) {
    throw unsupported();
  }

  const rows: Row[] = [];
  let removed: Paragraph[] = [];

  for (const change of changes) {
    if (change.removed) {
      removed = change.value;

      continue;
    }

    if (change.added) {
      pair(rows, removed, change.value);
    }

    for (const row of removed) {
      rows.push(whole(row, 'del'));
    }

    removed = [];

    if (!change.added) {
      for (const row of change.value) {
        rows.push({ ...row, changed: false, hidden: false });
      }
    }
  }

  for (const row of removed) {
    rows.push(whole(row, 'del'));
  }

  markHidden(rows, edits, whitespace);

  return rows.filter((row) => row.changed || row.style !== 'metadata');
};

const retainTableHeaders = (rows: Row[], visible: Set<number>) => {
  let head = -1;

  for (const [index, row] of rows.entries()) {
    if (row.style === 'tableHead') {
      head = index;
    }

    if (head >= 0 && row.style === 'tableRow' && visible.has(index)) {
      visible.add(head);
    }
  }
};

const nearby = (rows: Row[], visible: Set<number>, index: number, step: number) => {
  const radius = 3;
  const adjacent = rows[index + step];

  if (!adjacent) {
    return;
  }

  for (let j = index + step; j >= 0 && j < rows.length; j += step) {
    const row = rows[j];

    if (!row || row.changed) {
      break;
    }

    const distance = step < 0 ? adjacent.end - row.end : row.start - adjacent.start;

    if (distance >= radius) {
      break;
    }

    visible.add(j);
  }
};

const context = (rows: Row[], expanded: Set<number>) => {
  const visible = new Set(expanded);

  for (const [i, row] of rows.entries()) {
    if (!row.changed) {
      continue;
    }

    visible.add(i);

    nearby(rows, visible, i, -1);
    nearby(rows, visible, i, 1);
  }

  retainTableHeaders(rows, visible);

  return visible;
};

export const contextRows = (rows: Row[], expanded: Set<number>): Row[] => {
  const visible = context(rows, expanded);
  const result: Row[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];

    if (!row) {
      continue;
    }

    if (visible.has(i)) {
      result.push(row);

      continue;
    }

    const first = i;

    while (i + 1 < rows.length && !visible.has(i + 1)) {
      i++;
    }

    result.push({
      ...row,
      end: rows[i]?.end ?? row.end,
      parts: [],
      gap: { first, last: i, trailing: i === rows.length - 1 },
    });
  }

  return result;
};
