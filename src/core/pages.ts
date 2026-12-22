import { Buffer, isUtf8 } from 'node:buffer';

import { isPicturePath } from './pictures.ts';

interface Span {
  offset: number;
  size: number;
}

interface Slice {
  spans: Span[];
  left: number;
  right: number;
  deletions: number;
  additions: number;
}

interface Entry {
  path: string;
  status: string;
  from?: string;
  mode?: string;
  first: number;
  pages: number[];
  breaks?: number[];
  markdown?: boolean;
  image?: boolean;
  picture?: boolean;
  additions: number;
  deletions: number;
}

export interface PatchIndex {
  files: Entry[];
  slices: Slice[];
}

const newline = 10;
const limit = 96;
const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))?/u;

const previewOf = (path: string) => (/\.svg$/iu.test(path) ? 'image' : 'markdown');

const append = (slice: Slice, offset: number, size: number) => {
  const previous = slice.spans.at(-1);

  if (previous && previous.offset + previous.size === offset) {
    previous.size += size;
  } else {
    slice.spans.push({ offset, size });
  }
};

const newSlice = (left: number, right: number): Slice => ({
  left,
  right,
  deletions: 0,
  additions: 0,
  spans: [],
});

const modeStatuses = new Set(['M', 'R', 'C']);

const modeChange = (record: string[], status: string) => {
  const before = record[0]?.slice(1) ?? '';
  const after = record[1] ?? '';

  return modeStatuses.has(status) && before !== after ? before + ' → ' + after : undefined;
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

  return { file, cursor, special };
};

const countLine = (file: Entry, marker: string) => {
  if (marker === '+') {
    file.additions++;
  } else if (marker === '-') {
    file.deletions++;
  }
};

const separator = '\0\0';

export const readNames = (
  names: Uint8Array[],
  chunk: Uint8Array,
): { entries: string[]; patch: Uint8Array } | undefined => {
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

  const entries = Buffer.concat(names).toString('utf8').slice(0, -separator.length).split('\0');

  names.length = 0;

  return { entries, patch: bytes.subarray(end) };
};

export const indexPatch = (
  names: string[],
  files: Entry[],
  slices: Slice[],
  start: number,
): { push: (chunk: Uint8Array) => void; finish: () => number } => {
  let position = start;
  const fragments: Uint8Array[] = [];
  let file: Entry | undefined;
  let cursor = 0;
  let secondHalf = false;
  let current: Slice | undefined;
  let first = slices.length;
  let left = 0;
  let right = 0;
  let removed = 0;
  let added = 0;
  let inHunk = false;
  let regular = false;
  const unterminated = new Set<Slice>();

  // Additions for an earlier page may arrive after deletions opened its continuation.
  const finishHunk = () => {
    for (let i = first + 1; i < slices.length; i++) {
      const previous = slices[i - 1];
      const page = slices[i];

      if (page && previous && !page.additions) {
        page.right = previous.right + Math.max(0, previous.additions - 1);
      }
    }

    // The note about a missing final newline takes one row, below both columns.
    for (const page of unterminated) {
      const part = slices.indexOf(page, first) - (file?.first ?? 0);

      if (file) {
        file.pages[part] = (file.pages[part] ?? 0) + 1;
      }
    }

    unterminated.clear();
  };

  const nextFile = () => {
    finishHunk();

    if (!secondHalf) {
      const read = readEntry(names, cursor, slices.length);

      cursor = read.cursor;
      file = read.file;

      const plain = !read.special && file.status !== 'T';

      if (plain && isPicturePath(file.path)) {
        file.picture = true;
      }

      regular = plain && /\.(?:md|markdown|mdown|svg)$/iu.test(file.path);

      const { status } = file;

      files.push(file);
      secondHalf = status === 'T';
    } else {
      secondHalf = false;
    }

    inHunk = false;
    first = slices.length;
    current = newSlice(0, 0);
    slices.push(current);
    file?.pages.push(1);
  };

  const begin = (data: Buffer) => {
    const match = hunk.exec(data.toString());

    if (!match || !file) {
      return;
    }

    if (inHunk) {
      finishHunk();
      file.breaks ??= [];
      file.breaks.push(slices.length - file.first);
      first = slices.length;
      current = newSlice(0, 0);
      slices.push(current);
      file.pages.push(1);
    }

    inHunk = true;

    if (regular) {
      file[previewOf(file.path)] = true;
    }

    // An empty Git range names the line before the insertion point.
    left = Number(match[1]) + Number(match[2] === '0');
    right = Number(match[3]) + Number(match[4] === '0');

    if (current) {
      current.left = left - 1;
      current.right = right - 1;
    }

    removed = 0;
    added = 0;
  };

  // Git writes all deletions before the corresponding additions. Each side
  // advances independently until a context line joins them again.
  const record = (entry: Entry, marker: string) => {
    countLine(entry, marker);

    if (marker === ' ') {
      removed = Math.max(removed, added);
      added = removed;
    }

    const row = marker === '+' ? added : removed;
    const index = first + Math.floor(row / limit);
    const page = slices[index] ?? newSlice(left - 1, right - 1);

    slices[index] = page;
    current = page;
    const relative = index - entry.first;

    entry.pages[relative] = Math.max(entry.pages[relative] ?? 0, (row % limit) + 1);

    if (marker !== '+') {
      if (!page.deletions) {
        page.left = left;
      }

      page.deletions++;
      removed++;
      left++;
    }

    if (marker !== '-') {
      if (!page.additions) {
        page.right = right;
      }

      page.additions++;
      added++;
      right++;
    }
  };

  const read = (marker: string) => {
    if (marker === '\\' && current) {
      unterminated.add(current);
    } else if (file) {
      record(file, marker);
    }
  };

  const line = (data: Buffer) => {
    const marker = String.fromCharCode(data[0] ?? 0);

    if (marker === 'd' && data.toString('utf8', 0, 'diff --git '.length) === 'diff --git ') {
      nextFile();
    } else if (marker === '@') {
      begin(data);
    } else if (inHunk) {
      read(marker);
    }

    if (regular && !isUtf8(data)) {
      regular = false;

      if (file) {
        delete file.markdown;
        delete file.image;
      }
    }

    if (current) {
      append(current, position, data.length);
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

      finishHunk();

      return position;
    },
  };
};
