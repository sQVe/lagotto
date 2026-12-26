import { Effect } from 'effect';

import { holdsLine } from '../lineRanges.ts';
import type { Lines } from '../lineRanges.ts';
import type { Similar, SimilarEdit } from '../review.ts';
import { excerptOf, rangeOf, readWholeLines, startOfHunk } from './diffText.ts';
import type { Pages } from './diffText.ts';
import type { Snapshot } from './snapshot.ts';
import { changesWords, swapOf, wordsOf } from './swap.ts';
import type { Swap } from './swap.ts';

interface Edit extends Swap {
  /** The numbers of the line that went and of the one that took its place. */
  readonly oldLine: number;
  readonly line: number;
  readonly excerpt: (typeof SimilarEdit.Type)['excerpt'];
}

interface Alike {
  readonly edit: Edit;
  readonly same: (typeof SimilarEdit.Type)[];
  readonly other: (typeof SimilarEdit.Type)[];
}

/** The code before the swap tells rows with the same edit apart. */
const leadSize = 28;

/** Reads the lines of a diff, and reports each line that took the place of another. */
const editReader = (report: (edit: Edit) => void) => {
  let left = 0;
  let right = 0;
  let removed: string[] = [];
  let firstRemoved = 0;
  let added = 0;
  let inHunk = false;

  const startChange = () => {
    removed = [];
    firstRemoved = left;
    added = 0;
  };

  const pair = (now: string) => {
    const old = removed[added];
    const swap = old === undefined ? undefined : swapOf(old, now);

    if (swap) {
      const excerpt = excerptOf(now, swap.start, swap.to.length, leadSize);

      report({ ...swap, oldLine: firstRemoved + added, line: right, excerpt });
    }
  };

  return (line: string) => {
    const text = line.slice(1);
    const start = startOfHunk(line);

    if (start) {
      ({ left, right } = start);
      inHunk = true;
      startChange();
    }

    // The lines above the first hunk name the files, and look like changed ones.
    if (!inHunk) {
      return;
    }

    switch (line.charAt(0)) {
      case 'd':
        inHunk = false;

        break;
      case '-':
        if (added > 0) {
          startChange();
        }

        removed.push(text);
        left++;

        break;
      case '+':
        pair(text);
        added++;
        right++;

        break;
      case ' ':
        left++;
        right++;
        startChange();

        break;
      default:
    }
  };
};

/** More different edits than this are too many to compare at once. */
const mostCompared = 100;

const collect = (own: readonly Edit[], limit: number) => {
  const all: (Alike & { readonly words: string })[] = [];

  for (const edit of own) {
    const isKnown = all.some(({ edit: { from, to } }) => edit.from === from && edit.to === to);

    if (!isKnown && all.length < mostCompared) {
      all.push({ edit, words: wordsOf(edit.from), same: [], other: [] });
    }
  }

  const add = (file: number, found: Edit) => {
    for (const { edit, words, same, other } of all) {
      const isSame = edit.from === found.from && edit.to === found.to;
      const list = isSame ? same : other;
      const isAlike = isSame || changesWords(found, words);

      // One more than fits tells that there are more.
      if (isAlike && list.length <= limit) {
        list.push({ file, line: found.line, excerpt: found.excerpt });
      }
    }
  };

  return { all, add };
};

const cutTo = ({ edit: { from, to }, same, other }: Alike, limit: number): typeof Similar.Type => ({
  swap: { from, to },
  same: same.slice(0, limit),
  other: other.slice(0, Math.max(0, limit - same.length)),
  more: same.length + other.length > limit,
});

/**
 * Finds where the words that some lines replaced were replaced too. When those lines hold several
 * edits, the first one that was made elsewhere counts, or else the first one with any answer.
 */
export const similarEdits = Effect.fn('similarEdits')(function* (
  { slices, fileOf }: Snapshot,
  compared: {
    readonly file: number;
    readonly lines: Lines;
    readonly files: readonly number[];
    readonly limit: number;
    readonly isCurrent: () => boolean;
    /** The pages of a file as the reader sees them. */
    readonly drawn: (index: number) => Pages | undefined;
  },
) {
  const { file, lines, files, limit, isCurrent } = compared;

  const isCompared = ({ oldLine, line }: Edit) =>
    holdsLine(lines.old, oldLine) || holdsLine(lines.new, line);

  const isOwn = (index: number, edit: Edit) => index === file && isCompared(edit);

  const readEdits = (index: number, report: (edit: Edit) => void) => {
    const pages = compared.drawn(index);

    if (!pages) {
      return Effect.void;
    }

    const readLine = editReader(report);

    const take = (text: string) => {
      for (const line of text.split('\n')) {
        readLine(line);
      }

      return true;
    };

    return readWholeLines(fileOf(pages.first), rangeOf(pages, slices), { isCurrent, take });
  };

  const own: Edit[] = [];

  yield* readEdits(file, (edit) => {
    if (isOwn(file, edit)) {
      own.push(edit);
    }
  });

  if (own.length === 0) {
    return { same: [], other: [], more: false };
  }

  const { all, add } = collect(own, limit);

  for (const index of files) {
    yield* readEdits(index, (edit) => {
      if (!isOwn(index, edit)) {
        add(index, edit);
      }
    });
  }

  const found =
    all.find(({ same }) => same.length > 0) ?? all.find(({ other }) => other.length > 0) ?? all[0];

  return found ? cutTo(found, limit) : { same: [], other: [], more: false };
});
