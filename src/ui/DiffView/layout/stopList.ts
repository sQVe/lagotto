import type { Lines } from '../../../core/lineRanges.ts';
import type { Layout } from './place.ts';
import { blockKey } from './reviewLayout.ts';
import type { Block, FileEntry } from './reviewLayout.ts';
import { stopParts } from './stopParts.ts';
import type { RowsOn } from './stopParts.ts';
import { firstStop, stopIn, stopsIn } from './stops.ts';
import type { Stop } from './stops.ts';

interface Context {
  readonly blocks: () => readonly Block[];
  readonly startOf: (index: number) => number;
  readonly layout: () => Layout;
  /** The viewed lines of each file that is viewed in part. It is another map when they change. */
  readonly parts: () => ReadonlyMap<number, Lines>;
  readonly rowsOn: RowsOn;
}

/** A change as one, also when it is viewed in part. */
interface WholeChange {
  readonly start: Stop;
  /** The change below it. */
  readonly end: Stop | undefined;
  /** The numbers that its parts have in the file. */
  readonly parts: readonly number[];
  /** The number of what comes after it in the file, or of the first change there. */
  readonly after: number;
}

/**
 * The changes of the review as it is laid out now, from the top down. One that is viewed in part
 * counts as several.
 */
export interface StopList {
  readonly all: () => readonly Stop[];
  /** The place of the first change of a file, or of the next one when it has none. */
  readonly firstIn: (index: number) => number;
  /** Its place among the changes of its file. */
  readonly numberOf: (stop: Stop) => number;
  readonly after: (stop: Stop) => Stop | undefined;
  /** The last change that starts at or above a row. */
  readonly at: (place: Pick<Stop, 'block' | 'row'>) => Stop | undefined;
  /** The change that is at a row now, also after the review was laid out again. */
  readonly again: (place: Pick<Stop, 'block' | 'row'>) => Stop | undefined;
  /** The number that the change at a row has now, also after the review was laid out again. */
  readonly numberAt: (place: Pick<Stop, 'block' | 'row'>) => number;
  /** The change at a row before marks parted it, also after the review was laid out again. */
  readonly wholeAt: (place: Pick<Stop, 'block' | 'row'>) => WholeChange | undefined;
  /** Reads the changes again, because lines are drawn beside others now. */
  readonly renew: () => void;
  /** The number of the change with the lines of one from another layout, or that those are in. */
  readonly numberWith: (block: Block, lines: Pick<Stop, 'line' | 'removed'>) => number;
  /** The changes in a block that have a line. */
  readonly ofBlock: (block: Block) => readonly Stop[];
}

/** How many of some changes start at or above a row. */
const countTo = (stops: readonly Stop[], { block, row }: Pick<Stop, 'block' | 'row'>) =>
  firstStop(stops, (stop) => {
    const isHere = stop.block.top === block.top && stop.row <= row;

    return isHere || stop.block.top < block.top;
  });

export const stopList = ({ blocks, startOf, layout, parts, rowsOn }: Context): StopList => {
  let known:
    | {
        readonly blocks: readonly Block[];
        readonly parts: ReadonlyMap<number, Lines>;
        readonly stops: readonly Stop[];
      }
    | undefined;

  /** The changes of each file that is viewed in part, because a long one takes a while to read. */
  const read = new Map<
    FileEntry,
    { layout: Layout; viewed: Lines; stops: ReturnType<typeof stopParts> }
  >();

  const listedIn = (file: FileEntry, viewed: Lines | undefined) => {
    const drawn = layout();
    const last = read.get(file);

    if (last?.viewed === viewed && last?.layout === drawn) {
      return last.stops;
    }

    const listed = stopParts(file, drawn, viewed, rowsOn);

    if (viewed) {
      read.set(file, { layout: drawn, viewed, stops: listed });
    } else {
      read.delete(file);
    }

    return listed;
  };

  const all = () => {
    const now = blocks();
    const viewed = parts();

    if (known?.blocks !== now || known.parts !== viewed) {
      known = { blocks: now, parts: viewed, stops: stopsIn(now, layout(), viewed, listedIn) };
    }

    return known.stops;
  };

  const firstIn = (index: number) => {
    const start = startOf(index);

    return firstStop(all(), ({ block }) => block.top < start);
  };

  const at = (place: Pick<Stop, 'block' | 'row'>) => all()[countTo(all(), place) - 1];

  const numberOf = (stop: Stop) => all().indexOf(stop) - firstIn(stop.block.index);

  const again = ({ block, row }: Pick<Stop, 'block' | 'row'>) => {
    const now = blocks().find((other) => blockKey(other) === blockKey(block));
    const stop = now && at({ block: now, row });

    return stop?.block.index === block.index ? stop : undefined;
  };

  const wholeAt = ({ block, row }: Pick<Stop, 'block' | 'row'>): WholeChange | undefined => {
    const now = blocks();
    const here = now.find((other) => blockKey(other) === blockKey(block));
    const wholes = stopsIn(now, layout());
    const place = here ? countTo(wholes, { block: here, row }) : 0;
    const start = wholes[place - 1];

    if (start?.block.index !== block.index) {
      return undefined;
    }

    const end = wholes[place];
    const own = all().filter((stop) => stop.block.index === block.index);
    const first = countTo(own, start) - 1;
    const last = end?.block.index === block.index ? countTo(own, end) - 1 : own.length;

    return {
      start,
      end,
      parts: own.flatMap((_, number) => (number >= first && number < last ? number : [])),
      after: last % own.length,
    };
  };

  return {
    all,
    wholeAt,
    firstIn,
    numberOf,
    after: (stop) => all()[all().indexOf(stop) + 1],
    at,
    again,
    numberAt(place): number {
      const stop = again(place);

      return stop ? numberOf(stop) : 0;
    },
    renew(): void {
      known = undefined;
      read.clear();
    },
    numberWith: ({ file, index }, own) => {
      const viewed = parts().get(index);
      const listed = listedIn(file, viewed);
      const lines = listed.map(([, line, removed]) => ({ line, removed }));

      return stopIn(lines, own);
    },
    ofBlock(block): readonly Stop[] {
      const stops = all();
      const first = firstStop(stops, (stop) => stop.block.top < block.top);
      const result: Stop[] = [];

      for (let place = first; stops[place]?.block === block; place++) {
        const stop = stops[place];

        if (stop && stop.line > 0) {
          result.push(stop);
        }
      }

      return result;
    },
  };
};
