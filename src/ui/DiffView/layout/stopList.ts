import type { Layout } from './place.ts';
import type { Block } from './reviewLayout.ts';
import { firstStop, stopsIn } from './stops.ts';
import type { Stop } from './stops.ts';

interface Context {
  readonly blocks: () => readonly Block[];
  readonly startOf: (index: number) => number;
  readonly layout: () => Layout;
}

/** The changes of the review as it is laid out now, from the top down. */
export interface StopList {
  readonly all: () => readonly Stop[];
  /** The place of the first change of a file, or of the next one when it has none. */
  readonly firstIn: (index: number) => number;
  /** Its place among the changes of its file. */
  readonly numberOf: (stop: Stop) => number;
  readonly after: (stop: Stop) => Stop | undefined;
  /** The last change that starts at or above a row. */
  readonly at: (place: Pick<Stop, 'block' | 'row'>) => Stop | undefined;
  /** The changes in a block that have a line. */
  readonly ofBlock: (block: Block) => readonly Stop[];
}

export const stopList = ({ blocks, startOf, layout }: Context): StopList => {
  let known: { readonly blocks: readonly Block[]; readonly stops: readonly Stop[] } | undefined;

  const all = () => {
    const now = blocks();

    if (known?.blocks !== now) {
      known = { blocks: now, stops: stopsIn(now, layout()) };
    }

    return known.stops;
  };

  const firstIn = (index: number) => {
    const start = startOf(index);

    return firstStop(all(), ({ block }) => block.top < start);
  };

  return {
    all,
    firstIn,
    numberOf: (stop) => all().indexOf(stop) - firstIn(stop.block.index),
    after: (stop) => all()[all().indexOf(stop) + 1],
    at({ block, row }): Stop | undefined {
      const place = firstStop(all(), (stop) => {
        const isHere = stop.block.top === block.top && stop.row <= row;

        return isHere || stop.block.top < block.top;
      });

      return all()[place - 1];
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
