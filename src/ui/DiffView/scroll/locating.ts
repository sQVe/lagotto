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
  /** The line of the match last jumped to. A removed one has only the line that is now there. */
  const atMatch = async (index: number) => {
    const search = searching();
    const place = reading.matchPlace();
    const match = search?.lines[search.row];

    if (!place || match?.file !== index) {
      return undefined;
    }

    const { kind, line } = match;

    return kind === 'removed' ? places.atRemoved(place.block, line) : { index, line };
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
    // Without its page, neither has a line, and the change is the closest known place.
    const inSelection = places.inSelection(selected(), only).catch(() => undefined);
    const matched = atMatch(index).catch(() => undefined);

    const tell = async () => {
      const found = (await inSelection) ?? (await matched) ?? atChange;

      if (!signal.aborted) {
        report(found.index, found.line);
      }
    };

    tell().catch(reportError);
  };
};
