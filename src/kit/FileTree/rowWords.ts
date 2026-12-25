import { plural } from '../plural.ts';

interface Lines {
  readonly additions: number;
  readonly deletions: number;
}

export interface Whitespace {
  readonly hideWhitespace: boolean;
  readonly exposed: readonly number[];
}

// Most files are modified, so those show nothing. An untracked file is new to the reviewer.
const letters: Readonly<Record<string, string>> = { M: '', '?': 'A' };

export const letterFor = (status: string): string => letters[status] ?? status;

/** How many changed lines of a file are on screen. */
export const changedLines = (
  file: Lines & { readonly quiet?: Lines | undefined },
  index: number,
  { hideWhitespace, exposed }: Whitespace,
): number => {
  const isQuiet = hideWhitespace && !exposed.includes(index);
  const { additions, deletions } = (isQuiet ? file.quiet : undefined) ?? file;

  return additions + deletions;
};

/** What a row says about its file, in short for the eye and in words for a tooltip or a reader. */
export const describeRow = (
  {
    status,
    label,
    lines = 0,
    unread = false,
  }: {
    readonly status: string;
    readonly label: string;
    readonly lines?: number;
    /** Whether it was cleared without reading it. */
    readonly unread?: boolean;
  },
  viewed: boolean,
  left?: number,
  outside = false,
): { text: string; words: string } => {
  const letter = letterFor(status);
  const more = outside ? ' · Not in the filter' : '';

  if (left !== undefined && !viewed) {
    const text = (letter + ' ' + left + ' left').trimStart();

    return { text, words: label + ' · ' + plural(left, 'changed line') + ' not viewed' + more };
  }

  if (viewed) {
    return { text: letter, words: label + ' · Viewed' + more };
  }

  if (unread) {
    return { text: letter, words: label + ' · Not read' + more };
  }

  const changed = lines > 0 ? ' · ' + plural(lines, 'changed line') : '';

  return { text: letter, words: label + changed + more };
};

export const describeFolder = (
  files: number,
  holdsCurrent: boolean,
  selected = 0,
): { text: string; words: string } => {
  const text = plural(files, 'file');
  const current = holdsCurrent ? ', including the current file' : '';
  const some = selected > 0 ? ' · ' + selected + ' selected' : '';

  return { text, words: text + current + some };
};
