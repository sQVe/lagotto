import type { StopList } from '../layout/stopList.ts';
import type { Stop } from '../layout/stops.ts';
import type { Chosen } from './currentStop.ts';

interface Context {
  readonly spot: { readonly chosen: Chosen | undefined };
  readonly stops: Pick<StopList, 'again' | 'all' | 'firstIn' | 'numberAt'>;
  /** How far below the top of the screen a change starts. */
  readonly depthOnScreen: (stop: Stop) => number;
}

/**
 * Remembers which changes the reader went to and just marked. Other marks can part or join changes,
 * so call what it returns after that, to give those two the numbers that they have then.
 */
export const keepNumbers = ({ spot, stops, depthOnScreen }: Context): (() => void) => {
  const { chosen } = spot;
  const first = chosen ? stops.firstIn(chosen.index) : 0;
  const change = chosen?.change;
  const stop = typeof change === 'number' ? stops.all()[first + change] : undefined;
  const above = chosen?.marked && stops.all()[first + chosen.marked.change];
  const depth = stop && chosen?.depth !== undefined ? depthOnScreen(stop) : 0;

  return () => {
    if (chosen && stop?.block.index === chosen.index) {
      const now = stops.again(stop);

      chosen.change = stops.numberAt(stop);

      // The code stays where it is, also when the change starts at another line of it.
      if (typeof chosen.depth === 'number' && now) {
        chosen.depth += depthOnScreen(now) - depth;
      }
    }

    if (chosen?.marked && above) {
      chosen.marked = { ...chosen.marked, change: stops.numberAt(above) };
    }
  };
};
