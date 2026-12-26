import { diffArrays } from 'diff';

import { addLines, linesFrom, noLines } from '../../../core/lineRanges.ts';
import type { Lines } from '../../../core/lineRanges.ts';
import { assignLines, isToView, newSpan } from '../layout/rowLines.ts';
import type { Origin } from './origins.ts';
import { paragraphs, showsWithoutText } from './paragraphs.ts';
import type { Paragraph, Part } from './paragraphs.ts';
import type { Snapshot } from './reconstruct.ts';

export interface CodeBlock {
  /** The first row of the block. */
  readonly start: number;
  /** The most columns that a line needs beside its tabs, for each number of tabs in a line. */
  readonly columns: Map<number, number>;
}

export interface Row extends Paragraph {
  tableStart?: number;
  code?: CodeBlock;
  block?: 'ins' | 'del';
  changed: boolean;
  /** Whether the reader has to view it because a comment is about an unchanged line in it. */
  commented?: boolean;
  hidden: boolean;
  /**
   * The addresses of both versions of a picture, in place of text. A version is left out if it does
   * not exist, and empty if it cannot be drawn.
   */
  pictures?: { before?: string; after?: string };
  /** Where its earlier version was, when one row shows both. */
  before?: { start: number; end: number; origins?: readonly Origin[] };
  /** The lines that it shows and that the reader has to view. */
  lines?: Lines;
  gap?: { first: number; last: number; trailing: boolean };
}

interface WordChange {
  value: string;
  added: boolean;
  removed: boolean;
}

const unsupported = () => new Error('Use source for this document');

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

const destinationChange = (before: string, after: string) => {
  if (!before) {
    return 'Link added: ' + after;
  }

  if (!after) {
    return 'Link removed: ' + before;
  }

  return 'Destination: ' + before + ' → ' + after;
};

const trackAttributes = (old: Part, current: Part[]) => {
  for (const part of current) {
    if (old.href !== undefined && part.href !== undefined && old.href !== part.href) {
      part.tooltip = destinationChange(old.href, part.href);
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

const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' });

/** Not every language has spaces between its words. Only plain ones are quick to tell without it. */
const splitWords = (text: string) =>
  /^\w+$/u.test(text) ? [text] : Array.from(segmenter.segment(text), ({ segment }) => segment);

/** The words of a text, and the spaces and punctuation marks between them. */
const wordsOf = (text: string) =>
  text
    .split(/(\r?\n|[^\S\r\n]+|[\p{P}--_])/v)
    .flatMap((part, index) => (index % 2 === 1 ? part : splitWords(part)));

const compareWords = (before: string, after: string): WordChange[] | undefined => {
  const changes = diffArrays(wordsOf(before), wordsOf(after), { maxEditLength: 512 });

  return changes?.map(({ value, added, removed }) => ({ value: value.join(''), added, removed }));
};

const splitsColumns = (style: string, words: WordChange[]) => {
  if (style !== 'yamlTable' && !style.startsWith('table')) {
    return false;
  }

  return words.some((word) => {
    const changed = word.added || word.removed;

    return changed && /[\t\n]/u.test(word.value);
  });
};

const placeOf = ({ start, end, origins }: Paragraph) => ({
  start,
  end,
  ...(origins ? { origins } : {}),
});

const detail = (old: Paragraph, next: Paragraph) => {
  const before = prose(old);
  const after = prose(next);

  if (next.style === 'yamlTable' && before.split('\n')[0] !== after.split('\n')[0]) {
    return undefined;
  }

  const words = compareWords(before, after);

  if (!words || rewritten(words) || splitsColumns(next.style, words)) {
    return undefined;
  }

  const parts = showsWithoutText(next.style) ? next.parts : phrases(old, next, words);
  const comment = old.raw.includes('<!--') || next.raw.includes('<!--');

  const attributes =
    resources(old) !== resources(next) || parts.some((part) => part.tooltip !== undefined);

  const hidden = before === after || comment || attributes;
  const editPages = [...next.editPages, ...old.editPages];
  const page = editPages[0] ?? next.page;

  return { ...next, parts, changed: true, hidden, editPages, page, before: placeOf(old) };
};

const concealed = (row: Paragraph) => {
  const invisible = !showsWithoutText(row.style) && row.style !== 'pre' && !prose(row).trim();
  const image = row.parts.some((part) => Boolean(part.resource) && part.text.length > 0);

  return invisible || image || row.raw.includes('<!--');
};

const whole = (row: Paragraph, tag: 'ins' | 'del'): Row => ({
  block: tag,
  ...row,
  changed: true,
  hidden: concealed(row),
  parts: row.parts.map((part) => ({ ...part, tag })),
});

const isSame = (a: Paragraph, b: Paragraph) => {
  // It would match any other fence, such as one that opens a block further down.
  if (a.isChangedFence === true || b.isChangedFence === true) {
    return false;
  }

  return a.raw === b.raw && a.style === b.style && resources(a) === resources(b);
};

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

const assignLocations = (rows: Row[], editPages: number[]) => {
  let tableStart = 0;

  for (const [index, row] of rows.entries()) {
    if (row.style === 'tableHead' && rows[index - 1]?.style !== 'tableHead') {
      tableStart = index;
    }

    if (row.style.startsWith('table')) {
      row.tableStart = tableStart;
    }

    row.editPages = row.editPages.map((id) => editPages[id] ?? row.page);
    row.page = row.editPages[0] ?? row.page;
  }
};

const wideLetter =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Emoji_Presentation}\u3000-\u303F\uFF01-\uFF60]/u;

const measure = ({ columns }: CodeBlock, text: string) => {
  let tabs = 0;
  let letters = 0;

  for (const letter of text) {
    if (letter === '\t') {
      tabs++;
    } else {
      letters += wideLetter.test(letter) ? 2 : 1;
    }
  }

  columns.set(tabs, Math.max(columns.get(tabs) ?? 0, letters));
};

/** Lets the lines of a block of code move sideways as one, though each is a row of its own. */
const joinCode = (rows: Row[]) => {
  let block: CodeBlock = { start: 0, columns: new Map() };

  for (const [index, row] of rows.entries()) {
    if (row.style !== 'pre') {
      continue;
    }

    const above = rows[index - 1];
    const isBesideRemoved = above?.style === 'pre' && above.block === 'del' && row.block !== 'del';

    // The first line of the new version can come below lines that were removed from the block.
    if (row.continuesCode !== true && !isBesideRemoved) {
      block = { start: index, columns: new Map() };
    }

    measure(block, prose(row));
    row.code = block;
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
  editPages,
  changed,
}: Snapshot): Row[] => {
  const before = paragraphs(base, oldPages, oldEdits, changed.old);
  const next = paragraphs(after, pages, edits, changed.new);

  const changes = diffArrays(before, next, { comparator: isSame, maxEditLength: 2048 });

  if (!changes) {
    throw unsupported();
  }

  const rows: Row[] = [];
  let removed: Paragraph[] = [];
  let oldPlace = 0;

  for (const change of changes) {
    if (change.removed) {
      removed = change.value;
      oldPlace += change.value.length;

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
        const old = before[oldPlace++] ?? row;

        rows.push({ ...row, changed: false, hidden: false, before: placeOf(old) });
      }
    }
  }

  for (const row of removed) {
    rows.push(whole(row, 'del'));
  }

  markHidden(rows, edits, whitespace);

  assignLocations(rows, editPages);
  joinCode(rows);
  assignLines(rows, changed);

  return rows.filter((row) => row.changed || row.style !== 'metadata');
};

/**
 * Gives each unchanged line that a comment is about to the row that shows it. A line that no row
 * shows, such as a blank one, goes to the row above.
 */
export const assignCommented = (rows: readonly Row[], commented: Lines['new']): void => {
  const starts = rows.map((row) => (row.style === 'metadata' ? undefined : newSpan(row)?.start));
  const first = starts.findIndex((start) => start !== undefined);

  for (const [from, to] of commented) {
    for (let line = from; line <= to; line++) {
      const above = starts.findLastIndex((start) => start !== undefined && start < line);
      const row = rows[above === -1 ? first : above];

      if (row) {
        row.commented = true;
        row.lines = addLines(row.lines ?? noLines, linesFrom([], [line]));
      }
    }
  }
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
    if (!isToView(row)) {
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
