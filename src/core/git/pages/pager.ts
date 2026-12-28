import type { LineRange, Lines } from '../../lineRanges.ts';

export interface Slice {
  spans: { offset: number; size: number }[];
  left: number;
  right: number;
  deletions: number;
  additions: number;
  /** What the page says, when no part of the patch does. */
  text?: string;
}

/**
 * Where the next change starts: the row, counted from the start of the file, and the line of the new
 * version, or 0 for a file without lines. A change that starts with lines only removed has its old
 * line too.
 */
export type Stop = [row: number, line: number, removed?: number];

/**
 * Edited lines without unchanged ones between them: the row where they start, the first old and new
 * line, and how many of each there are.
 */
export type Edit = [row: number, old: number, removed: number, next: number, added: number];

export interface Pager {
  /**
   * Starts the diff of a file. A changed file type has two. The first line of each comment gets a
   * stop as well, unless its lines are edited. Its last line in the new version is known by its first.
   */
  readonly open: (commented?: ReadonlyMap<number, number>) => void;
  readonly hunk: (left: number, right: number, first: boolean) => void;
  /** Returns the page of the file that holds the line, and its row there. */
  readonly line: (marker: string) => readonly [page: number, row: number];
  /** The note about a missing final newline. */
  readonly note: () => void;
  /** Says that the content differs, in place of lines. */
  readonly binary: () => void;
  readonly text: (offset: number, size: number) => void;
  readonly close: () => {
    slices: Slice[];
    rows: number[];
    breaks: number[];
    stops: Stop[];
    edits: Edit[];
    changed: Lines;
    /** The unchanged new lines that a stop is there for, because of a comment. */
    commented: readonly LineRange[];
  };
}

const limit = 96;

/** The most unchanged lines between two edits that share a stop. */
const nearby = 3;

/** How far below a stop an edit can start and still be on screen with it. */
const reach = 30;

const newSlice = (left: number, right: number): Slice => ({
  left,
  right,
  deletions: 0,
  additions: 0,
  spans: [],
});

/** Adds the next line to ranges that rise. */
const addLine = (ranges: [number, number][], line: number) => {
  const last = ranges.at(-1);

  if (last?.[1] === line - 1) {
    last[1] = line;
  } else {
    ranges.push([line, line]);
  }
};

export const pager = (columns: 1 | 2): Pager => {
  const slices: Slice[] = [];
  const rows: number[] = [];
  const breaks: number[] = [];
  const notes: Slice[] = [];
  const stops: Stop[] = [];
  const edits: Edit[] = [];
  const changed = { old: new Array<[number, number]>(), new: new Array<[number, number]>() };
  let current = newSlice(0, 0);
  let first = 0;
  let left = 0;
  let right = 0;
  let removed = 0;
  let added = 0;
  let rowsAbove = 0;
  /** The stop that starts in the lines being read, until an unchanged line follows. */
  let started: Stop | undefined;
  /** The edit that is being read. */
  let edit: Edit | undefined;
  /** The old line after the last edit. */
  let edited: number | undefined;
  let marked: ReadonlyMap<number, number> = new Map();
  const commented: [number, number][] = [];
  /** What the last stop is about, when that is for a comment. */
  let noted: [number, number] | undefined;

  const finishHunk = () => {
    // Additions for an earlier page may arrive after deletions opened its continuation.
    for (let i = first + 1; i < slices.length; i++) {
      const previous = slices[i - 1];
      const page = slices[i];

      if (page && previous && !page.additions) {
        page.right = previous.right + Math.max(0, previous.additions - 1);
      }
    }

    // Two columns show a note on both sides in one row. One column needs a row for each.
    for (const page of columns === 2 ? new Set(notes) : notes) {
      const part = slices.indexOf(page, first);

      rows[part] = (rows[part] ?? 0) + 1;
    }

    notes.length = 0;
  };

  const nextPage = () => {
    finishHunk();
    started = undefined;
    edit = undefined;
    rowsAbove = rows.slice(first).reduce((total, count) => total + count, rowsAbove);
    first = slices.length;
    current = newSlice(0, 0);
    slices.push(current);
    rows.push(1);
  };

  const open = (comments: ReadonlyMap<number, number> = new Map()) => {
    nextPage();
    edited = undefined;
    marked = comments;
    noted = undefined;
  };

  const hunk = (nextLeft: number, nextRight: number, isFirst: boolean) => {
    if (!isFirst) {
      breaks.push(slices.length);
      nextPage();
    }

    left = nextLeft;
    right = nextRight;
    current.left = left - 1;
    current.right = right - 1;
    removed = 0;
    added = 0;
  };

  /** Adds a stop when an edit starts here, unless the last stop shows it too. */
  const noteEdit = (row: number, isRemoval: boolean) => {
    if (noted && right - noted[1] <= nearby) {
      stops.pop();
      commented.pop();
    }

    noted = undefined;

    const unchanged = edited === undefined ? Infinity : left - edited;
    const distance = row - (stops.at(-1)?.[0] ?? 0);

    const hidden = unchanged > 0 && distance > reach;

    if (unchanged > nearby || hidden) {
      started = isRemoval ? [row, right, left] : [row, right];
      stops.push(started);
    } else if (!isRemoval) {
      started?.splice(2);
    }
  };

  /** Adds a stop for a comment under a line that is not edited, unless another stop shows it too. */
  const noteComment = (row: number) => {
    const last = marked.get(right);

    if (last === undefined) {
      return;
    }

    const isByEdit = edited !== undefined && left - edited <= nearby;

    if (isByEdit) {
      return;
    }

    if (noted && right - noted[1] <= nearby) {
      noted[1] = Math.max(last, noted[1]);
    } else {
      noted = [right, last];
      stops.push([row, right]);
      commented.push(noted);
    }
  };

  const noteChange = (row: number, isRemoved: boolean) => {
    noteEdit(row, isRemoved);

    if (!edit) {
      edit = [row, left, 0, right, 0];
      edits.push(edit);
    }

    if (isRemoved) {
      edit[2]++;
      addLine(changed.old, left);

      // A note before a deletion belongs to the new version. In one column Pierre
      // leaves it out when removed lines follow on the same page.
      if (columns === 1 && notes.at(-1) === current) {
        notes.pop();
      }
    } else {
      edit[4]++;
      addLine(changed.new, right);
    }
  };

  // Git writes all deletions before the corresponding additions. In two columns each side
  // advances independently until a context line joins them again.
  const line = (marker: string) => {
    if (marker === ' ' || columns === 1) {
      removed = Math.max(removed, added);
      added = removed;
    }

    const row = marker === '+' ? added : removed;
    const index = first + Math.floor(row / limit);
    const page = slices[index] ?? newSlice(left - 1, right - 1);

    slices[index] = page;
    current = page;
    rows[index] = Math.max(rows[index] ?? 0, (row % limit) + 1);

    if (marker === ' ') {
      noteComment(rowsAbove + row);
    } else {
      noteChange(rowsAbove + row, marker === '-');
    }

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

    if (marker === ' ') {
      started = undefined;
      edit = undefined;
    } else {
      edited = left;
    }

    return [index, row % limit] as const;
  };

  const note = () => {
    notes.push(current);
  };

  const binary = () => {
    stops.push([rowsAbove, 0]);
  };

  const text = (offset: number, size: number) => {
    const previous = current.spans.at(-1);

    if (previous && previous.offset + previous.size === offset) {
      previous.size += size;
    } else {
      current.spans.push({ offset, size });
    }
  };

  const close = () => {
    finishHunk();

    return { slices, rows, breaks, stops, edits, changed, commented };
  };

  return { open, hunk, line, note, binary, text, close };
};
