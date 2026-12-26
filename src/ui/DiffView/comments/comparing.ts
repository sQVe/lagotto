import { noLines } from '../../../core/lineRanges.ts';
import type { Lines } from '../../../core/lineRanges.ts';
import type { About } from './about.ts';

interface Context {
  readonly signal: AbortSignal;
  /** The file that the reader is in. */
  readonly spot: { readonly current: number };
  readonly aboutHere: () => Promise<About | undefined>;
  readonly report: (index: number, lines: Lines) => void;
}

/** Tells which lines to find similar edits for. An unchanged place has none. */
export const comparing =
  ({ signal, spot, aboutHere, report }: Context): (() => void) =>
  () => {
    aboutHere()
      .then((about) => {
        if (!signal.aborted) {
          report(about?.index ?? spot.current, about?.covered.lines ?? noLines);
        }
      })
      .catch(reportError);
  };
