import { Buffer, isAscii, isUtf8 } from 'node:buffer';

import { holdsHidden } from '../../hiddenCharacters.ts';
import type { LineRange, Lines } from '../../lineRanges.ts';
import { isPicturePath } from '../../picturePath.ts';
import { moveFinder } from './moves.ts';
import type { Move } from './moves.ts';
import { pager } from './pager.ts';
import type { Edit, Slice, Stop } from './pager.ts';

/** The first old and the first new line of a page, or the next ones when it has none. */
type Start = [number, number];

/** Unchanged lines that a diff leaves out: the first old and new one, and how many there are. */
type Gap = [old: number, next: number, lines?: number];

interface Unified {
  first: number;
  pages: number[];
  breaks?: number[];
  stops?: Stop[];
  edits?: Edit[];
  /** Where each page starts, to find a line again in the other layout. */
  starts: { split: Start[]; unified: Start[] };
}

interface Paged {
  first: number;
  pages: number[];
  breaks?: number[];
  stops?: Stop[];
  edits?: Edit[];
  unified?: Unified;
  /** What is hidden before each hunk and after the last one, which the patch cannot count. */
  gaps?: Gap[];
  /** What Git wrote after the line numbers of each hunk, byte by byte. */
  headings?: string[];
  additions: number;
  deletions: number;
  /** The blocks of lines that stand elsewhere in the new version. */
  moves?: readonly Move[];
  /** The unchanged new lines that are there because comments are about them. */
  commented?: readonly LineRange[];
}

/** The diff of a file that leaves out whitespace changes, and how it compares with the whole one. */
export interface Quiet extends Paged {
  /** The changed lines that it shows. Some can be unchanged in the whole diff. */
  shown: Lines;
  /** The changed lines of the whole diff. */
  all: Lines;
  /** Where each page starts in two columns, for this diff and the whole one. */
  starts: { quiet: Start[]; whole: Start[] };
}

export interface Entry extends Paged {
  path: string;
  status: string;
  from?: string;
  mode?: string;
  quiet?: Quiet;
  /** Where each page starts, when the rows of the pages above it do not tell. */
  pageStarts?: Start[];
  markdown?: boolean;
  image?: boolean;
  picture?: boolean;
  /** The id of the old version, for a file that can hide lines. */
  old?: string;
  /** The line that starts the diff of the file, which names it byte by byte. */
  header?: string;
  /** The line with the ids of both versions. */
  ids?: string;
  changed?: Lines;
  /** Whether an added line has a character that nobody can see. */
  hiddenCharacters?: boolean;
}

export interface PatchIndex {
  files: Entry[];
  slices: Slice[];
}

/** What Git lists before its patches, as text and with one character for each byte. */
interface Listed {
  entries: string[];
  bytes: string[];
}

const newline = 10;
const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))?(?: @@ ?([^\n]*))?/u;

const previewOf = (path: string) => (/\.svg$/iu.test(path) ? 'image' : 'markdown');

const keptStatuses = new Set(['M', 'R', 'C']);

const modeChange = (record: string[], status: string) => {
  const before = record[0]?.slice(1) ?? '';
  const after = record[1] ?? '';

  return keptStatuses.has(status) && before !== after ? before + ' → ' + after : undefined;
};

// A raw record reads `:<old mode> <new mode> <old id> <new id> <status>`, then the path, with the
// source path first for a rename or copy.
const readEntry = (names: string[], start: number, first: number) => {
  let cursor = start;
  const record = names[cursor++]?.split(' ') ?? [];
  const status = record.at(-1)?.charAt(0) ?? '?';
  const from = status === 'R' || status === 'C' ? names[cursor++] : undefined;
  const path = names[cursor++] ?? '';
  const file: Entry = { path, status, first, pages: [], additions: 0, deletions: 0 };
  const mode = modeChange(record, status);

  if (from !== undefined) {
    file.from = from;
  }

  if (mode !== undefined) {
    file.mode = mode;
  }

  const special = record.slice(0, 2).some((value) => /^:?(?:120000|160000)$/u.test(value));

  return { file, cursor, special, old: record[2] };
};

const controls = new Map([
  ['a', '\u0007'],
  ['b', '\b'],
  ['t', '\t'],
  ['n', '\n'],
  ['v', '\v'],
  ['f', '\f'],
  ['r', '\r'],
]);

const octal = 8;

/** Undoes how Git writes unusual characters in a header. */
const unquote = (header: string) =>
  header.replace(/"|\\(?:[0-7]{3}|.)/gu, (written) => {
    const code = written.slice(1);
    const isByte = /^\d/u.test(code);

    return isByte
      ? String.fromCharCode(Number.parseInt(code, octal))
      : (controls.get(code) ?? code);
  });

/**
 * Finds the place in the list of the file that a patch is for. Git lists all files before it compares
 * them, so a file that was put back to the base in between has no patch.
 */
const findListed = ({ bytes }: Listed, start: number, header: string) => {
  const line = unquote(header);
  let place = start;

  while (place < bytes.length) {
    const { file, cursor } = readEntry(bytes, place, 0);
    const { path, from = path } = file;

    if (line === `diff --git a/${from} b/${path}\n`) {
      return place;
    }

    place = cursor;
  }

  throw new Error('Git wrote a patch for a file that it did not list.');
};

/** Reads a file whose name nobody listed. Its header says which one it is. */
const readUnlisted = (header: string, cursor: number, first: number) => {
  const file: Entry = { path: header, status: 'M', first, pages: [], additions: 0, deletions: 0 };

  return { file, cursor, special: false, old: '' };
};

const countLine = (file: Entry, marker: string) => {
  if (marker === '+') {
    file.additions++;
  } else if (marker === '-') {
    file.deletions++;
  }
};

/** A byte order mark says at the start of a file how to read it, and only hides elsewhere. */
const addsHidden = (data: Buffer, isStart: boolean) => {
  if (isAscii(data)) {
    return false;
  }

  const text = data.toString('utf8', 1);

  const shown = isStart ? text.replace(/^\uFEFF/u, '') : text;

  return holdsHidden(shown);
};

export const startsOf = (slices: readonly Slice[]): Start[] =>
  slices.map(({ left, right, deletions, additions }): Start => [
    deletions > 0 ? left : left + 1,
    additions > 0 ? right : right + 1,
  ]);

/** Notes what is hidden before a hunk, and that all after it is hidden as far as the patch says. */
const noteHunk = (
  file: Entry,
  { old, next }: { old: number; next: number },
  { removed, added, heading }: { removed: number; added: number; heading: string },
) => {
  file.gaps ??= [[1, 1]];
  file.headings ??= [];
  file.headings.push(heading);

  const last = file.gaps.at(-1);

  if (last) {
    last[2] = old - last[0];
  }

  file.gaps.push([old + removed, next + added]);
};

const separator = '\0\0';
const binary = 'Binary files ';
const ids = 'index ';

/**
 * Stands in for the lines of a file that nobody edited and that has none to show.
 * src/ui/DiffView/pages/pageRenderer/summary.ts looks for the words.
 */
export const unchangedFile = 'This file did not change.';

export const readNames = (
  names: Uint8Array[],
  chunk: Uint8Array,
): (Listed & { patch: Uint8Array }) | undefined => {
  if (chunk.length === 0) {
    return undefined;
  }

  const bytes = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  const across = names.at(-1)?.at(-1) === 0 && bytes[0] === 0;
  const split = bytes.indexOf(separator);

  if (!across && split === -1) {
    names.push(bytes);

    return undefined;
  }

  const end = across ? 1 : split + separator.length;

  names.push(bytes.subarray(0, end));

  const listed = Buffer.concat(names).subarray(0, -separator.length);

  names.length = 0;

  return {
    entries: listed.toString('utf8').split('\0'),
    bytes: listed.toString('latin1').split('\0'),
    patch: bytes.subarray(end),
  };
};

/**
 * Finds the pages of a patch. Without names, the header of each file is its path. An array names the
 * file of every patch, in order.
 */
export const indexPatch = (
  names: string[] | Listed | undefined,
  files: Entry[],
  slices: Slice[],
  start: number,
  /** The first and last lines of the comments in each path, in the new version. */
  commented: ReadonlyMap<string, ReadonlyMap<number, number>> = new Map(),
): { push: (chunk: Uint8Array) => void; finish: () => number } => {
  const listed = Array.isArray(names) ? undefined : names;
  const entries = Array.isArray(names) ? names : names?.entries;
  let position = start;
  const fragments: Uint8Array[] = [];
  let file: Entry | undefined;
  let cursor = 0;
  let secondHalf = false;
  let split = pager(2);
  let unified = pager(1);
  let moved = moveFinder();
  let inHunk = false;
  let regular = false;
  /** Whether the next line in the new version is the first one of the file. */
  let isStart = false;

  const add = (added: readonly Slice[]) => {
    const first = slices.length;

    for (const slice of added) {
      slices.push(slice);
    }

    return first;
  };

  const closeFile = () => {
    if (!file) {
      return;
    }

    const two = split.close();
    const one = unified.close();

    file.first = add(two.slices);
    file.pages = two.rows;

    if (two.breaks.length > 0) {
      file.breaks = two.breaks;
    }

    if (two.stops.length > 0) {
      file.stops = two.stops;
    }

    if (two.edits.length > 0) {
      file.edits = two.edits;
    }

    file.changed = two.changed;

    const moves = moved.finish();

    if (moves.length > 0) {
      file.moves = moves;
    }

    if (two.commented.length > 0) {
      file.commented = two.commented;
    }

    // A replacement can shift a page boundary even when a missing newline offsets the extra row.
    const samePages =
      one.rows.length === two.rows.length &&
      one.slices.every((slice, index) => {
        const other = two.slices[index];

        return (
          one.rows[index] === two.rows[index] &&
          slice.deletions === other?.deletions &&
          slice.additions === other.additions
        );
      });

    if (!samePages) {
      file.unified = {
        first: add(one.slices),
        pages: one.rows,
        ...(one.breaks.length > 0 ? { breaks: one.breaks } : {}),
        stops: one.stops,
        edits: one.edits,
        starts: { split: startsOf(two.slices), unified: startsOf(one.slices) },
      };
    } else if (keptStatuses.has(file.status) && two.rows.length > two.breaks.length + 1) {
      file.pageStarts = startsOf(two.slices);
    }

    split = pager(2);
    unified = pager(1);
    moved = moveFinder();
  };

  const findCommented = (entry: Entry | undefined) => commented.get(entry?.path ?? '');

  const nextFile = (data: Buffer) => {
    if (!secondHalf) {
      closeFile();
      const header = data.toString('latin1');

      if (listed) {
        cursor = findListed(listed, cursor, header);
      }

      const read = entries
        ? readEntry(entries, cursor, slices.length)
        : readUnlisted(header, cursor, slices.length);

      cursor = read.cursor;
      file = read.file;
      file.header = header;

      const plain = !read.special && file.status !== 'T';

      if (plain && isPicturePath(file.path)) {
        file.picture = true;
      }

      regular = plain && /\.(?:md|markdown|mdown|svg)$/iu.test(file.path);

      const { status } = file;

      if (!read.special && keptStatuses.has(status) && read.old !== undefined) {
        file.old = read.old;
      }

      files.push(file);
      secondHalf = status === 'T';
    } else {
      secondHalf = false;
    }

    inHunk = false;

    const lines = findCommented(file);

    split.open(lines);
    unified.open(lines);
  };

  const begin = (data: Buffer) => {
    // Every byte of the heading counts, because it is looked up in the file later.
    const match = hunk.exec(data.toString('latin1'));

    if (!match || !file) {
      return;
    }

    if (regular) {
      file[previewOf(file.path)] = true;
    }

    // An empty Git range names the line before the insertion point.
    const left = Number(match[1]) + Number(match[2] === '0');
    const right = Number(match[3]) + Number(match[4] === '0');

    if (file.old !== undefined) {
      const removed = Number(match[2] ?? 1);
      const added = Number(match[4] ?? 1);

      noteHunk(file, { old: left, next: right }, { removed, added, heading: match[5] ?? '' });
    }

    split.hunk(left, right, !inHunk);
    unified.hunk(left, right, !inHunk);
    moved.hunk(left, right);
    inHunk = true;
    isStart = right === 1;
  };

  const noteMoved = ({ status }: Entry, marker: string, data: Buffer) => {
    // Only a file with an old and a new version can have lines that moved.
    if (keptStatuses.has(status)) {
      const end = data.at(-1) === newline ? data.length - 1 : data.length;

      moved.line(marker, data.subarray(1, end));
    }
  };

  const read = (entry: Entry, marker: string, data: Buffer) => {
    if (!inHunk) {
      const isBinary = data.toString('utf8', 0, binary.length) === binary;

      if (isBinary || data.toString('utf8', 0, unchangedFile.length) === unchangedFile) {
        split.binary();
        unified.binary();
      } else if (marker === 'i' && data.toString('utf8', 0, ids.length) === ids) {
        entry.ids = data.toString('latin1');
      }
    } else if (marker === '\\') {
      split.note();
      unified.note();
      moved.note();
    } else {
      countLine(entry, marker);
      split.line(marker);
      unified.line(marker);

      noteMoved(entry, marker, data);

      if (marker === '+' && entry.hiddenCharacters !== true && addsHidden(data, isStart)) {
        entry.hiddenCharacters = true;
      }

      isStart &&= marker === '-';
    }
  };

  const line = (data: Buffer) => {
    const marker = String.fromCharCode(data[0] ?? 0);

    if (marker === 'd' && data.toString('utf8', 0, 'diff --git '.length) === 'diff --git ') {
      nextFile(data);
    } else if (marker === '@') {
      begin(data);
    } else if (file) {
      read(file, marker, data);
    }

    if (regular && !isUtf8(data)) {
      regular = false;

      if (file) {
        delete file.markdown;
        delete file.image;
      }
    }

    if (file) {
      split.text(position, data.length);
      unified.text(position, data.length);
    }

    position += data.length;
  };

  return {
    push(chunk: Uint8Array): void {
      const data = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
      let offset = 0;
      let end = data.indexOf(newline);

      while (end >= 0) {
        const part = data.subarray(offset, end + 1);

        if (fragments.length === 0) {
          line(part);
        } else {
          fragments.push(part);
          line(Buffer.concat(fragments));
          fragments.length = 0;
        }

        offset = end + 1;
        end = data.indexOf(newline, offset);
      }

      if (offset < data.length) {
        fragments.push(data.subarray(offset));
      }
    },
    finish(): number {
      if (fragments.length > 0) {
        line(Buffer.concat(fragments));
      }

      closeFile();

      return position;
    },
  };
};
