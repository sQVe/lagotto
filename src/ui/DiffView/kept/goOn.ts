import type { StopList } from '../layout/stopList.ts';
import { firstStop } from '../layout/stops.ts';
import type { Stop } from '../layout/stops.ts';
import { drawnIn } from '../mounted.ts';
import type { MountedBlocks } from '../mounted.ts';
import type { PageCache } from '../pages/pageCache.ts';
import type { StopDepths } from '../partMarks/stopDepths.ts';
import type { Moving } from '../scroll/moving.ts';
import type { ReadingSpot } from '../scroll/readingSpot.ts';
import { readLines } from '../scroll/sameLine.ts';
import { linesOf } from '../selection/codeRange.ts';
import type { KeptReview } from './kept.ts';

interface Context {
  readonly older: KeptReview;
  /** Whether the reader was at a change that has to stay the current one. */
  readonly initial: { readonly holdsCurrent?: boolean };
  readonly node: Pick<HTMLElement, 'getBoundingClientRect'>;
  readonly mounted: MountedBlocks;
  readonly cache: Pick<PageCache, 'peek'>;
  readonly spot: Pick<ReadingSpot, 'checkHeld'>;
  readonly stops: Pick<StopList, 'all' | 'numberOf'>;
  readonly depths: Pick<StopDepths, 'depthOf'>;
  readonly scrollPosition: () => number;
  readonly move: Pick<Moving, 'pick' | 'toChange'>;
}

/** Makes what the reader was at the current file or change again, once its line is back in place. */
export const goOn =
  ({
    older,
    initial: { holdsCurrent = false },
    node,
    mounted,
    cache,
    spot,
    stops,
    depths,
    scrollPosition,
    move,
  }: Context): (() => void) =>
  () => {
    const held = holdsCurrent ? spot.checkHeld() : undefined;

    if (held) {
      const { page, side, line } = held.place;
      const own = readLines(cache.peek(page) ?? '')[side][line];
      const all = stops.all();
      const drawn = drawnIn(mounted, page);
      const element = drawn && linesOf(drawn, side)[line];
      const edge = node.getBoundingClientRect().top;
      // At the ends of the diff, the line cannot go to where it was.
      const shown = element ? element.getBoundingClientRect().top - edge : held.top;
      const top = scrollPosition() + shown;
      const topOf = (stop: Stop) => stop.block.top + depths.depthOf(stop);
      const next = firstStop(all, (stop) => topOf(stop) <= top + 1);
      const [above, below] = [all[next - 1], all[next]];

      const isFirstLine = above !== undefined && topOf(above) >= top - 1;
      // A changed line belongs to the change that starts at or above it.
      const isInside = own?.isChanged === true || isFirstLine;
      const nearest = isInside ? [above, below] : [below, above];
      const stop = nearest.find((one) => one?.block.index === held.index);

      if (stop) {
        move.toChange(held.index, stops.numberOf(stop), false);
      }
    } else if (older.picked !== undefined) {
      move.pick(older.picked);
    }
  };
