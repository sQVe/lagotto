import type { LineRange } from '../../../core/lineRanges.ts';
import type { HiddenLines, OldFile, Pages } from '../../../core/review.ts';
import { pagesIn } from '../layout/place.ts';
import type { PagedFile } from '../layout/place.ts';
import type { Read } from '../selection/copiedText.ts';

/** What a gap still hides, and whether the file has code on both sides of it. */
export interface Gap extends HiddenLines {
  /** Which gap of the file it is, from the top. */
  readonly gap: number;
  readonly above: boolean;
  readonly below: boolean;
}

/** Lines that the reader opened, drawn and read as a page of their own. */
export interface OpenedPage extends HiddenLines {
  readonly page: number;
}

interface GapParts {
  readonly above: readonly OpenedPage[];
  /** What is left between the opened lines. */
  readonly hidden: Gap | undefined;
  readonly below: readonly OpenedPage[];
}

/** Which hidden lines to open: some below the code above, some above the code below, or all. */
export type From = 'above' | 'below' | 'all';

/** Whether a file hides code now, or shows all of it because the reader opened it. */
export type Shown = 'part' | 'whole';

export interface OldReaders {
  readonly old: (index: number, signal: AbortSignal, withScopes?: boolean) => Promise<OldFile>;
  readonly hidden: (lines: HiddenLines, signal?: AbortSignal) => Promise<string>;
}

/** What the reader opened in a file, by its old lines, which a newer diff can have too. */
export interface KeptLines {
  readonly ranges: readonly LineRange[];
  readonly isWhole: boolean;
}

export interface Edge {
  readonly from: 'above' | 'below';
  readonly name: string;
  readonly lines: number;
  /** The whole comment above the function, while it is hidden. */
  readonly comment?: string;
  /** Its first sentence, in the one gap that hides it. */
  readonly sentence?: string;
}

export interface Heading {
  readonly text: string;
  readonly comment?: string;
}

type Scope = NonNullable<OldFile['scopes']>[number];

export interface Gaps {
  readonly readScopes: (index: number, redraw: (index: number) => void) => void;
  readonly edgeOf: (gap: Gap) => Edge | undefined;
  readonly partsOf: (index: number, gap: number) => GapParts;
  /** The part of the file that the code below a gap starts in, while its first line is hidden. */
  readonly headingOf: (gap: Gap) => Heading | undefined;
  readonly open: (index: number, gap: number, from: From, size?: number) => void;
  readonly openAll: (index: number) => void;
  readonly closeAll: (index: number) => void;
  /** The hidden lines that are open, by their numbers in the new version. */
  readonly openedIn: (index: number) => readonly LineRange[];
  /** What to open again in a newer review, for each file where the reader opened something. */
  readonly keep: () => ReadonlyMap<number, KeptLines>;
  /** Opens the same lines again after a file shows its other diff, as far as they join its code. */
  readonly turn: (index: number) => void;
  /** The opened lines with a page number, or nothing for a page of the review. */
  readonly openedAt: (page: number) => OpenedPage | undefined;
  /** Says nothing for a file that hides no code, as far as is known. */
  readonly shown: (index: number) => Shown | undefined;
  /** Reads a page of the review, or of opened lines. */
  readonly read: Read;
  /**
   * Reads the old versions of the files near the screen, then a few at a time of those ahead, in
   * their order. Stops reading the others.
   */
  readonly follow: (near: ReadonlySet<number>, ahead?: readonly number[]) => void;
  /** Whether a file hides code at its end, and it is not known yet how much. */
  readonly awaitsEnd: (index: number) => boolean;
  /** Whether the old version of a file is still being read. */
  readonly isAsking: (index: number) => boolean;
}

/** Whether an edit removed lines of a scope or added some between them. */
const isEdited = ({ first, last }: Scope, edits: PagedFile['edits'] = []) =>
  edits.some(([, old, removed]) =>
    removed > 0 ? old <= last && old + removed > first : first < old && old <= last,
  );

/** A start below the gap takes priority over an end above it. */
const edgeOf = (
  { old, lines }: HiddenLines,
  scopes: readonly Scope[],
  isToldHere: (scope: Scope) => boolean,
): (Edge & { readonly scope: Scope }) | undefined => {
  const end = old + lines;

  const lower = scopes.findLast((scope) => {
    const { first, last } = scope;
    // The first line can be on screen while the comment above it is not.
    const isCommentHidden = first === end && isToldHere(scope);
    const isCutOff = first < end || isCommentHidden;

    return old <= first && isCutOff && last >= end;
  });

  if (lower) {
    const size = end - Math.max(old, lower.start);

    return { from: 'below', name: lower.name, lines: size, scope: lower };
  }

  const upper = scopes.findLast(({ first, last }) => first < old && old <= last && last < end);

  return upper && { from: 'above', name: upper.name, lines: upper.last - old + 1, scope: upper };
};

export const wholeActions = { part: 'Show the whole file', whole: 'Hide unchanged code' };

/** What turns a file to its other view, by the one that shows. */
export const viewActions = { rendered: 'Show source', source: 'Show preview' };

/** Each arrow reveals this many lines. Only larger gaps have arrows. */
export const gapStep = 20;

/** How many old versions to read at once, besides those near the screen. */
const aheadLimit = 4;

/** As many rows as a page of the review has at most. */
const pageRows = 96;

const none: GapParts = { above: [], hidden: undefined, below: [] };

const linesIn = (pages: readonly OpenedPage[]) =>
  pages.reduce((total, { lines }) => total + lines, 0);

/** Whether a diff is known to hide code before the old file is read. */
export const hidesCode = (gaps: PagedFile['gaps'] = []): boolean =>
  gaps.some((gap) => (gap[2] ?? 0) > 0);

const endOf = ({ first, pages: { length } }: Pages) => first + length;

/** How many of the hidden lines at one end were open in the other diff. */
const countOpen = (before: readonly LineRange[], { old, lines }: Gap, from: 'above' | 'below') => {
  const end = old + lines;
  let count = 0;

  while (count < lines) {
    const line = from === 'above' ? old + count : end - 1 - count;
    const range = before.find(([first, last]) => first <= line && line <= last);

    if (!range) {
      break;
    }

    count = from === 'above' ? range[1] + 1 - old : end - range[0];
  }

  return Math.min(count, lines);
};

/**
 * Holds which hidden lines are open in one version of the review. The files can be replaced by ones
 * that show their other diff.
 */
export const gapStore = (
  files: readonly PagedFile[],
  readPage: Read,
  readers: OldReaders,
  signal: AbortSignal,
  learned: (index: number) => void,
  kept: ReadonlyMap<number, KeptLines> = new Map(),
): Gaps => {
  const opened = new Map<number, Map<number, GapParts>>();
  /** The old lines that the reader opened in each file, in either diff. */
  const ranges = new Map<number, LineRange[]>();
  /** Every page so far. A copy can still need lines that have closed since. */
  const pages = new Map<number, OpenedPage>();
  const numbers = new Map<string, number>();
  /** The files to open to the end once their length is known. */
  const whole = new Set<number>();
  /** The files whose length could not be read. */
  const unanswered = new Set<number>();
  const known = new Map<number, OldFile>();
  const scopes = new Map<number, OldFile['scopes']>();
  const asked = new Map<number, AbortController>();
  const asking = new Set<AbortController>();
  let ahead: readonly number[] = [];
  let lastNear: ReadonlySet<number> = new Set();

  // Opened lines get numbers after all pages of the review, in both layouts.
  const firstPage = files.reduce((most, file) => {
    const diffs = [file, file.quiet ?? file];
    const ends = diffs.flatMap((diff) => [endOf(diff), endOf(pagesIn(diff, 'unified'))]);

    return Math.max(most, ...ends);
  }, 0);

  const isQuiet = (index: number) => files[index]?.isQuiet === true;

  const gapsOf = (index: number) => files[index]?.gaps ?? [];

  const partsOf = (index: number, gap: number): GapParts => {
    const [old, next, counted] = gapsOf(index)[gap] ?? [];

    if (old === undefined || next === undefined) {
      return none;
    }

    const { above, below } = opened.get(index)?.get(gap) ?? none;
    const lines = counted ?? (known.get(index)?.lines ?? 0) - old + 1;
    const shown = linesIn(above);
    const left = lines - shown - linesIn(below);

    const hidden = {
      index,
      gap,
      old: old + shown,
      next: next + shown,
      lines: left,
      above: gap > 0,
      below: gap < gapsOf(index).length - 1,
    };

    return { above, hidden: left > 0 ? hidden : undefined, below };
  };

  const partsIn = (index: number) => gapsOf(index).map((_, gap) => partsOf(index, gap));

  const hides = (index: number, first: number, last: number) =>
    partsIn(index).some(
      ({ hidden }) =>
        hidden !== undefined && first >= hidden.old && last < hidden.old + hidden.lines,
    );

  const hiddenComment = (index: number, { start, first, about }: Scope) =>
    about && hides(index, start, first - 1) ? { comment: about.comment } : {};

  const addPages = ({ index, old, next, lines }: HiddenLines) => {
    const added: OpenedPage[] = [];

    for (let start = 0; start < lines; start += pageRows) {
      const size = Math.min(pageRows, lines - start);
      const name = [index, isQuiet(index), old + start, size].join(':');
      const page = numbers.get(name) ?? firstPage + pages.size;
      const quiet = isQuiet(index) ? { quiet: true } : {};
      const part = { index, old: old + start, next: next + start, lines: size, ...quiet, page };

      numbers.set(name, page);
      pages.set(page, part);
      added.push(part);
    }

    return added;
  };

  /** Opens lines of a gap, and says which old lines those are. */
  const openLines = (
    index: number,
    gap: number,
    from: From,
    size = gapStep,
  ): LineRange | undefined => {
    const { above, hidden, below } = partsOf(index, gap);

    if (!hidden || size === 0) {
      return undefined;
    }

    const lines = from === 'all' ? hidden.lines : Math.min(size, hidden.lines);
    const skipped = from === 'below' ? hidden.lines - lines : 0;

    const added = addPages({
      index,
      old: hidden.old + skipped,
      next: hidden.next + skipped,
      lines,
    });

    const parts =
      from === 'below'
        ? { above, hidden: undefined, below: [...added, ...below] }
        : { above: [...above, ...added], hidden: undefined, below };

    opened.set(index, (opened.get(index) ?? new Map<number, GapParts>()).set(gap, parts));

    const first = hidden.old + skipped;

    return [first, first + lines - 1];
  };

  const open = (index: number, gap: number, from: From, size?: number) => {
    const range = openLines(index, gap, from, size);

    if (range) {
      const own = ranges.get(index) ?? [];

      own.push(range);
      ranges.set(index, own);
    }
  };

  const openGaps = (index: number) => {
    gapsOf(index).forEach((_, gap) => {
      open(index, gap, 'all');
    });
  };

  /**
   * Opens what was open in the other diff. Only what the reader opens is remembered, so turning back
   * also finds what did not fit here.
   */
  const openAgain = (index: number, gap: number) => {
    if (whole.has(index)) {
      openLines(index, gap, 'all');

      return;
    }

    for (const from of ['above', 'below'] as const) {
      const { hidden } = partsOf(index, gap);

      if (hidden) {
        openLines(index, gap, from, countOpen(ranges.get(index) ?? [], hidden, from));
      }
    }
  };

  const turn = (index: number) => {
    opened.delete(index);

    for (const gap of gapsOf(index).keys()) {
      openAgain(index, gap);
    }
  };

  const ask = (index: number, done: () => void) => {
    const controller = new AbortController();

    asked.set(index, controller);
    asking.add(controller);

    readers
      .old(index, AbortSignal.any([signal, controller.signal]))
      .then((file) => {
        asking.delete(controller);
        queueMicrotask(done);

        if (!signal.aborted && !controller.signal.aborted) {
          known.set(index, file);

          // The length of the last gap is only known now.
          if (whole.has(index)) {
            openGaps(index);
          } else {
            openAgain(index, gapsOf(index).length - 1);
          }

          learned(index);
        }
      })
      // Without an answer the end of the file stays as it was. Coming back here asks again, and so
      // does another try to open the whole file.
      .catch(() => {
        asking.delete(controller);
        queueMicrotask(done);

        if (!signal.aborted && !controller.signal.aborted) {
          unanswered.add(index);

          if (whole.delete(index)) {
            learned(index);
          }
        }
      });
  };

  const askAhead = () => {
    const next = ahead.filter((index) => files[index]?.gaps !== undefined && !asked.has(index));

    if (!signal.aborted) {
      next.slice(0, Math.max(0, aheadLimit - asking.size)).forEach((index) => {
        ask(index, askAhead);
      });
    }
  };

  const openAll = (index: number) => {
    whole.add(index);

    if (unanswered.delete(index)) {
      ask(index, askAhead);
    }

    openGaps(index);
  };

  for (const [index, { ranges: own, isWhole }] of kept) {
    ranges.set(index, [...own]);

    if (isWhole) {
      whole.add(index);
    }

    turn(index);
  }

  return {
    partsOf,
    readScopes(index, redraw) {
      if (scopes.has(index) || !files[index]?.gaps) {
        return;
      }

      // Keep the fallback for this snapshot even if the request fails.
      scopes.set(index, undefined);

      readers
        .old(index, signal, true)
        .then((file) => {
          if (!signal.aborted && file.scopes) {
            scopes.set(index, file.scopes);
            redraw(index);
          }
        })
        .catch(() => undefined);
    },
    edgeOf: (gap) => {
      const { index, old, lines } = gap;

      const isToldHere = (scope: Scope) => {
        const isHidden = old <= scope.start && scope.first <= old + lines;

        return scope.about !== undefined && isHidden && isEdited(scope, files[index]?.edits);
      };

      const found = edgeOf(gap, scopes.get(index) ?? [], isToldHere);

      if (!found) {
        return undefined;
      }

      const { scope, ...edge } = found;
      const sentence = isToldHere(scope) ? scope.about?.sentence : undefined;

      return {
        ...edge,
        ...hiddenComment(index, scope),
        ...(sentence === undefined ? {} : { sentence }),
      };
    },
    headingOf: ({ index, gap, old, lines }) => {
      const around = scopes
        .get(index)
        ?.findLast(({ first, last }) => first < old && last >= old + lines);

      // Git can name another function than the one around the lines.
      if (around) {
        const isHidden = hides(index, around.first, around.first);

        return isHidden ? { text: around.name, ...hiddenComment(index, around) } : undefined;
      }

      const { headings = [], quietHeadings = [] } = known.get(index) ?? {};
      const own = isQuiet(index) ? quietHeadings : headings;
      const heading = own.find((other) => other.gap === gap);

      return heading && hides(index, heading.line, heading.line)
        ? { text: heading.text }
        : undefined;
    },
    open,
    openAll,
    closeAll: (index) => {
      whole.delete(index);
      opened.delete(index);
      ranges.delete(index);
    },
    openedIn: (index) =>
      partsIn(index)
        .flatMap(({ above, below }) => above.concat(below))
        .map(({ next, lines }) => [next, next + lines - 1]),
    keep: () => {
      const touched = new Set([...ranges.keys(), ...whole]);

      return new Map(
        Array.from(touched, (index) => [
          index,
          { ranges: ranges.get(index) ?? [], isWhole: whole.has(index) },
        ]),
      );
    },
    turn,
    openedAt: (page) => pages.get(page),
    shown: (index) => {
      const isEndKnown = known.has(index) || whole.has(index);
      const isOpened = opened.has(index);
      const hasMore = isOpened && !isEndKnown;

      if (hasMore || partsIn(index).some(({ hidden }) => hidden)) {
        return 'part';
      }

      return isOpened ? 'whole' : undefined;
    },
    read: (number, reading) => {
      const lines = pages.get(number);

      return lines ? readers.hidden(lines, reading) : readPage(number, reading);
    },
    awaitsEnd: (index) => {
      const isCounted = gapsOf(index).every((gap) => gap[2] !== undefined);

      return !isCounted && !known.has(index) && !unanswered.has(index);
    },
    isAsking: (index) => {
      const controller = asked.get(index);

      return controller !== undefined && asking.has(controller);
    },
    follow: (near, next = []) => {
      const wanted = new Set([...near, ...next]);

      ahead = next;

      for (const [index, controller] of asked) {
        if (!wanted.has(index) && !known.has(index)) {
          controller.abort();
          asking.delete(controller);
          asked.delete(index);
          unanswered.delete(index);
        }
      }

      for (const index of near) {
        // It can have failed while the file was still ahead.
        const isRetry = !lastNear.has(index) && unanswered.delete(index);

        const isDue = isRetry || !asked.has(index);

        if (files[index]?.gaps && isDue) {
          ask(index, askAhead);
        }
      }

      lastNear = near;
      askAhead();
    },
  };
};
