import type { LineRange } from '../lineRanges.ts';
import { pagesIn } from './place.ts';
import type { PagedFile } from './place.ts';
import type { Read } from './selection.ts';

/** Unchanged lines of a file, from an old and a new line on. */
export interface HiddenLines {
  readonly index: number;
  readonly old: number;
  readonly next: number;
  readonly lines: number;
}

/** The old version of a file, as far as it tells about the hidden lines. */
export interface OldFile {
  readonly lines: number;
  readonly headings: readonly {
    readonly gap: number;
    readonly line: number;
    readonly text: string;
  }[];
}

/** What a gap still hides, and whether the file has code on both sides of it. */
interface Gap extends HiddenLines {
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
  readonly old: (index: number, signal: AbortSignal) => Promise<OldFile>;
  readonly hidden: (lines: HiddenLines, signal?: AbortSignal) => Promise<string>;
}

export interface Gaps {
  readonly partsOf: (index: number, gap: number) => GapParts;
  /** The part of the file that the code below a gap starts in, while its first line is hidden. */
  readonly headingOf: (gap: Gap) => string | undefined;
  readonly open: (index: number, gap: number, from: From) => void;
  readonly openAll: (index: number) => void;
  readonly closeAll: (index: number) => void;
  /** The hidden lines that are open, by their numbers in the new version. */
  readonly openedIn: (index: number) => readonly LineRange[];
  /** Says nothing for a file that hides no code, as far as is known. */
  readonly shown: (index: number) => Shown | undefined;
  /** Reads a page of the review, or of opened lines. */
  readonly read: Read;
  /** Reads the old versions of the files near the screen, and stops reading the others. */
  readonly follow: (near: ReadonlySet<number>) => void;
}

/** What a reader can do about a file that shows part or all of its code. */
export const wholeActions = { part: 'Show the whole file', whole: 'Hide unchanged code' };

/** How many lines an arrow opens. A shorter gap has no arrows. */
export const gapStep = 20;

/** As many rows as a page of the review has at most. */
const pageRows = 96;

const none: GapParts = { above: [], hidden: undefined, below: [] };

const linesIn = (pages: readonly OpenedPage[]) =>
  pages.reduce((total, { lines }) => total + lines, 0);

/** Holds which hidden lines are open, until the review is reloaded. */
export const gapStore = (
  files: readonly PagedFile[],
  readPage: Read,
  readers: OldReaders,
  signal: AbortSignal,
  learned: (index: number) => void,
): Gaps => {
  const opened = new Map<number, Map<number, GapParts>>();
  /** Every page so far. A copy can still need lines that have closed since. */
  const pages = new Map<number, OpenedPage>();
  const numbers = new Map<string, number>();
  /** The files to open to the end once their length is known. */
  const whole = new Set<number>();
  /** The files whose length could not be read. */
  const unanswered = new Set<number>();
  const known = new Map<number, OldFile>();
  const asked = new Map<number, AbortController>();

  // Opened lines get numbers after all pages of the review, in both layouts.
  const firstPage = files.reduce((most, file) => {
    const ends = [pagesIn(file, 'split'), pagesIn(file, 'unified')].map(
      ({ first, pages: { length } }) => first + length,
    );

    return Math.max(most, ...ends);
  }, 0);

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

  const addPages = ({ index, old, next, lines }: HiddenLines) => {
    const added: OpenedPage[] = [];

    for (let start = 0; start < lines; start += pageRows) {
      const size = Math.min(pageRows, lines - start);
      const name = [index, old + start, size].join(':');
      const page = numbers.get(name) ?? firstPage + pages.size;
      const part = { index, old: old + start, next: next + start, lines: size, page };

      numbers.set(name, page);
      pages.set(page, part);
      added.push(part);
    }

    return added;
  };

  const open = (index: number, gap: number, from: From) => {
    const { above, hidden, below } = partsOf(index, gap);

    if (!hidden) {
      return;
    }

    const lines = from === 'all' ? hidden.lines : Math.min(gapStep, hidden.lines);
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
  };

  const openGaps = (index: number) => {
    gapsOf(index).forEach((_, gap) => {
      open(index, gap, 'all');
    });
  };

  const ask = (index: number) => {
    const controller = new AbortController();

    asked.set(index, controller);

    readers
      .old(index, AbortSignal.any([signal, controller.signal]))
      .then((file) => {
        if (!signal.aborted && !controller.signal.aborted) {
          known.set(index, file);

          if (whole.has(index)) {
            openGaps(index);
          }

          learned(index);
        }
      })
      // Without an answer the end of the file stays as it was. Coming back here asks again, and so
      // does another try to open the whole file.
      .catch(() => {
        if (!signal.aborted && !controller.signal.aborted) {
          unanswered.add(index);

          if (whole.delete(index)) {
            learned(index);
          }
        }
      });
  };

  const openAll = (index: number) => {
    whole.add(index);

    if (unanswered.delete(index)) {
      ask(index);
    }

    openGaps(index);
  };

  return {
    partsOf,
    headingOf: ({ index, gap }) => {
      const heading = known.get(index)?.headings.find((other) => other.gap === gap);

      if (!heading) {
        return undefined;
      }

      const isHidden = partsIn(index).some(
        ({ hidden }) =>
          hidden !== undefined &&
          heading.line >= hidden.old &&
          heading.line < hidden.old + hidden.lines,
      );

      return isHidden ? heading.text : undefined;
    },
    open,
    openAll,
    closeAll: (index) => {
      whole.delete(index);
      opened.delete(index);
    },
    openedIn: (index) =>
      partsIn(index)
        .flatMap(({ above, below }) => above.concat(below))
        .map(({ next, lines }) => [next, next + lines - 1]),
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
    follow: (near) => {
      for (const [index, controller] of asked) {
        if (!near.has(index) && !known.has(index)) {
          controller.abort();
          asked.delete(index);
          unanswered.delete(index);
        }
      }

      for (const index of near) {
        if (files[index]?.gaps && !asked.has(index)) {
          ask(index);
        }
      }
    },
  };
};
