import type { Search } from '../matchMarks.ts';
import type { CurrentStop } from '../partMarks/currentStop.ts';
import type { Selected } from '../selection/selection.ts';
import type { CurrentLine } from './currentLine.ts';
import type { ReadingSpot } from './readingSpot.ts';

interface Context {
  readonly signal: AbortSignal;
  readonly spot: Pick<ReadingSpot, 'checkChosen' | 'chosen' | 'current'>;
  readonly draw: () => void;
  readonly reading: Pick<CurrentStop, 'matchPlace' | 'now'>;
  readonly places: CurrentLine;
  readonly searching: () => Search | undefined;
  readonly selected: () => readonly Selected[];
  /** Answers where the reader is, at a line of the new version of a file. */
  readonly report: (index: number, line: number) => void;
}

/** Tells where the reader is, in one file, or anywhere for -1. */
export const locating = ({
  signal,
  spot,
  draw,
  reading,
  places,
  searching,
  selected,
  report,
}: Context): ((wanted: number) => void) => {
  /** The line of the match last jumped to. A removed one has no line, only its change. */
  const matchedLine = () => {
    const search = searching();
    const match = reading.matchPlace() && search?.lines[search.row];

    return match && match.kind !== 'removed' ? { index: match.file, line: match.line } : undefined;
  };

  return (wanted) => {
    spot.checkChosen();
    // A scroll just before it can have made another file the current one.
    draw();

    const stop = reading.now();
    const near = stop?.block.index ?? spot.chosen?.index ?? spot.current;
    const only = wanted < 0 ? undefined : wanted;
    const index = only ?? near;
    const atChange = stop?.block.index === index ? places.atStop(stop) : places.inFile(index);
    const match = matchedLine();
    const change = match?.index === index ? match : atChange;

    const tell = (found = change) => {
      if (!signal.aborted) {
        report(found.index, found.line);
      }
    };

    places
      .inSelection(selected(), only)
      // Without its page, a selection has no line, and the change is the closest known place.
      .catch(() => undefined)
      .then(tell)
      .catch(reportError);
  };
};
