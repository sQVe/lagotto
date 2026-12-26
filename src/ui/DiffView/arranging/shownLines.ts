import { addLines } from '../../../core/lineRanges.ts';
import type { LineRange } from '../../../core/lineRanges.ts';
import type { Gaps, Shown } from '../gaps/gaps.ts';
import type { Documents, FileEntry } from '../layout/reviewLayout.ts';
import { newSpan } from '../layout/rowLines.ts';

/** How much a file shows, and the lines it shows that can be outside its diff. */
export interface Told {
  readonly shown?: Shown;
  /** How a file that has a preview is drawn. */
  readonly view?: 'source' | 'rendered';
  readonly opened: readonly LineRange[];
}

interface Context {
  readonly documents: Pick<Documents, 'loaded' | 'rendered'>;
  readonly files: readonly Pick<FileEntry, 'image' | 'markdown'>[];
  /** The rows of each document that the reader opened, by their place. */
  readonly expansions: ReadonlyMap<number, ReadonlySet<number>>;
  readonly gaps: Pick<Gaps, 'openedIn' | 'shown'>;
  readonly tell: (now: ReadonlyMap<number, Told>) => void;
}

/** Tells the page how much each file shows, and in which way, when that changes. */
export interface ShownLines {
  readonly of: (index: number) => Shown | undefined;
  readonly report: (indices: Iterable<number>) => void;
  /** Remembers what a file shows without telling it, unless it was told before. */
  readonly note: (index: number) => void;
}

export const shownLines = ({ files, documents, expansions, gaps, tell }: Context): ShownLines => {
  const told = new Map<number, Told>();

  const shownOf = (index: number): Shown | undefined => {
    if (!documents.rendered.has(index)) {
      return gaps.shown(index);
    }

    if (documents.loaded.get(index)?.visible.some(({ gap }) => gap) === true) {
      return 'part';
    }

    const isOpened = (expansions.get(index)?.size ?? 0) > 0;

    return documents.loaded.has(index) && isOpened ? 'whole' : undefined;
  };

  /** The lines that can be outside the diff, unless the file is a document that is not here now. */
  const openedOf = (index: number): readonly LineRange[] | undefined => {
    if (!documents.rendered.has(index)) {
      return addLines({ old: [], new: gaps.openedIn(index) }).new;
    }

    const view = documents.loaded.get(index);

    // A block can start above the lines that Git shows around a change, or end below them.
    const spans = (view?.visible ?? []).flatMap((row): LineRange[] => {
      const span = row.gap ? undefined : newSpan(row);

      return span && span.start < span.end ? [[span.start + 1, span.end]] : [];
    });

    return view && addLines({ old: [], new: spans }).new;
  };

  const viewOf = (index: number) => {
    const file = files[index];

    if (file?.markdown !== true && file?.image !== true) {
      return undefined;
    }

    return documents.rendered.has(index) ? ('rendered' as const) : ('source' as const);
  };

  /** Until the document loads, keep the last reported open lines, if any. */
  const toldNow = (index: number): Told => {
    const shown = shownOf(index);
    const opened = openedOf(index) ?? told.get(index)?.opened ?? [];

    const view = viewOf(index);

    return { ...(shown && { shown }), ...(view && { view }), opened };
  };

  return {
    of: shownOf,
    report(indices): void {
      const changed = new Map<number, Told>();

      for (const index of indices) {
        const last = told.get(index);
        const now = toldNow(index);
        const isSameLines = String(last?.opened ?? []) === String(now.opened);

        const isSame = last?.shown === now.shown && last?.view === now.view && isSameLines;

        if (!isSame) {
          told.set(index, now);
          changed.set(index, now);
        }
      }

      // Many files can change at once, so they go together.
      if (changed.size > 0) {
        tell(changed);
      }
    },
    note(index): void {
      if (!told.has(index)) {
        told.set(index, toldNow(index));
      }
    },
  };
};
