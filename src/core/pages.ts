import { Buffer, isUtf8 } from 'node:buffer';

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
}

export interface PatchIndex {
  files: Entry[];
  slices: Slice[];
}

const newline = 10;
const limit = 96;
const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))?/u;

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
  const file: Entry = { path: names[cursor++] ?? '', status, first, pages: [] };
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

export const indexPatch = (
  names: string[],
  files: Entry[],
  slices: Slice[],
  start: number,
): { push: (chunk: Uint8Array) => void; finish: () => number } => {
  let position = start;
  let remainder = Buffer.alloc(0);
  let file: Entry | undefined;
  let cursor = 0;
  let secondHalf = false;
  let current: Slice | undefined;
  let first = 0;
  let left = 0;
  let right = 0;
  let removed = 0;
  let added = 0;
  let inHunk = false;
  let regular = false;

  const nextFile = () => {
    if (!secondHalf) {
      const read = readEntry(names, cursor, slices.length);

      cursor = read.cursor;
      file = read.file;

      regular =
        !read.special && file.status !== 'T' && /\.(?:md|markdown|mdown)$/iu.test(file.path);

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
      file.breaks ??= [];
      file.breaks.push(slices.length - file.first);
      first = slices.length;
      current = newSlice(0, 0);
      slices.push(current);
      file.pages.push(1);
    }

    inHunk = true;

    if (regular) {
      file.markdown = true;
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
  const record = (marker: string) => {
    if (!file || marker === '\\') {
      return;
    }

    if (marker === ' ') {
      removed = Math.max(removed, added);
      added = removed;
    }

    const row = marker === '+' ? added : removed;
    const index = first + Math.floor(row / limit);
    const page = slices[index] ?? newSlice(left - 1, right - 1);

    slices[index] = page;
    current = page;
    const relative = index - file.first;

    file.pages[relative] = Math.max(file.pages[relative] ?? 0, (row % limit) + 1);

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

  const line = (data: Buffer) => {
    const marker = String.fromCharCode(data[0] ?? 0);

    if (marker === 'd' && data.toString('utf8', 0, 'diff --git '.length) === 'diff --git ') {
      nextFile();
    } else if (marker === '@') {
      begin(data);
    } else if (inHunk) {
      record(marker);
    }

    if (regular && !isUtf8(data)) {
      regular = false;

      if (file) {
        delete file.markdown;
      }
    }

    if (current) {
      append(current, position, data.length);
    }

    position += data.length;
  };

  return {
    push(chunk: Uint8Array): void {
      const data = Buffer.concat([remainder, chunk]);
      let offset = 0;
      let end = data.indexOf(newline);

      while (end >= 0) {
        line(data.subarray(offset, end + 1));
        offset = end + 1;
        end = data.indexOf(newline, offset);
      }

      remainder = data.subarray(offset);
    },
    finish(): number {
      if (remainder.length > 0) {
        line(remainder);
      }

      return position;
    },
  };
};
