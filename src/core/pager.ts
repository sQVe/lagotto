export interface Slice {
  spans: { offset: number; size: number }[];
  left: number;
  right: number;
  deletions: number;
  additions: number;
  /** The version of the first line: 1 when only the new one has it, otherwise 0. */
  leading: 0 | 1;
}

export interface Pager {
  /** Starts the diff of a file. A changed file type has two. */
  readonly open: () => void;
  readonly hunk: (left: number, right: number, first: boolean) => void;
  readonly line: (marker: string) => void;
  /** The note about a missing final newline. */
  readonly note: () => void;
  readonly text: (offset: number, size: number) => void;
  readonly close: () => { slices: Slice[]; rows: number[]; breaks: number[] };
}

const limit = 96;

const newSlice = (left: number, right: number): Slice => ({
  left,
  right,
  deletions: 0,
  additions: 0,
  leading: 0,
  spans: [],
});

/** Divides the diff of one file into pages, drawn in two columns or in one. */
export const pager = (columns: 1 | 2): Pager => {
  const slices: Slice[] = [];
  const rows: number[] = [];
  const breaks: number[] = [];
  const notes: Slice[] = [];
  let current = newSlice(0, 0);
  let first = 0;
  let left = 0;
  let right = 0;
  let removed = 0;
  let added = 0;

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

  const open = () => {
    finishHunk();
    first = slices.length;
    current = newSlice(0, 0);
    slices.push(current);
    rows.push(1);
  };

  const hunk = (nextLeft: number, nextRight: number, isFirst: boolean) => {
    if (!isFirst) {
      breaks.push(slices.length);
      open();
    }

    left = nextLeft;
    right = nextRight;
    current.left = left - 1;
    current.right = right - 1;
    removed = 0;
    added = 0;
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

    if (page.deletions + page.additions === 0) {
      page.leading = marker === '+' ? 1 : 0;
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
  };

  const note = () => {
    notes.push(current);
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

    return { slices, rows, breaks };
  };

  return { open, hunk, line, note, text, close };
};
