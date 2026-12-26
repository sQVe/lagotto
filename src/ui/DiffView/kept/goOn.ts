import type { Block } from '../layout/reviewLayout.ts';
import type { StopList } from '../layout/stopList.ts';
import { firstStop, holdsChange } from '../layout/stops.ts';
import type { Stop } from '../layout/stops.ts';
import { drawnIn } from '../mounted.ts';
import type { MountedBlocks } from '../mounted.ts';
import type { PageCache } from '../pages/pageCache.ts';
import type { StopDepths } from '../partMarks/stopDepths.ts';
import type { Moving } from '../scroll/moving.ts';
import type { ReadingSpot } from '../scroll/readingSpot.ts';
import { readLines } from '../scroll/sameLine.ts';
import { linesOf } from '../selection/codeRange.ts';

interface Context {
  /** Whether the reader was at a change that has to stay the current one. */
  readonly initial: { readonly holdsCurrent?: boolean };
  readonly node: Pick<HTMLElement, 'getBoundingClientRect'>;
  readonly mounted: MountedBlocks;
  readonly cache: Pick<PageCache, 'peek'>;
  readonly blocks: () => readonly Block[];
  readonly spot: Pick<ReadingSpot, 'checkHeld' | 'returned'>;
  readonly stops: Pick<StopList, 'all' | 'numberOf'>;
  readonly depths: Pick<StopDepths, 'depthOf'>;
  readonly scrollPosition: () => number;
  readonly move: Pick<Moving, 'pickAgain' | 'toChange'>;
}

/** Makes what the reader was at the current file or change again, once its line or row is back in place. */
export const goOn = ({
  initial: { holdsCurrent = false },
  node,
  mounted,
  cache,
  blocks,
  spot,
  stops,
  depths,
  scrollPosition,
  move,
}: Context): (() => void) => {
  const topOf = (stop: Stop) => stop.block.top + depths.depthOf(stop);

  const heldLine = () => {
    const held = spot.checkHeld();

    if (!held) {
      return undefined;
    }

    const { page, side, line } = held.place;
    const own = readLines(cache.peek(page) ?? '')[side][line];
    const drawn = drawnIn(mounted, page);
    const element = drawn && linesOf(drawn, side)[line];
    const edge = node.getBoundingClientRect().top;
    // At the ends of the diff, the line cannot go to where it was.
    const shown = element ? element.getBoundingClientRect().top - edge : held.top;

    return {
      index: held.index,
      top: scrollPosition() + shown,
      isChanged: own?.isChanged === true,
    };
  };

  const heldRow = () => {
    const { returned } = spot;
    const block = blocks().find(({ row }) => row !== undefined && row === returned);

    return block && { index: block.index, top: block.top, isChanged: holdsChange(block) };
  };

  return () => {
    const place = holdsCurrent ? (heldRow() ?? heldLine()) : undefined;

    if (!place) {
      move.pickAgain();

      return;
    }

    const { index, top, isChanged } = place;
    const all = stops.all();
    const next = firstStop(all, (stop) => topOf(stop) <= top + 1);
    const [above, below] = [all[next - 1], all[next]];
    const isFirstLine = above !== undefined && topOf(above) >= top - 1;
    // A changed line belongs to the change that starts at or above it.
    const nearest = isChanged || isFirstLine ? [above, below] : [below, above];
    const stop = nearest.find((one) => one?.block.index === index);

    if (stop) {
      move.toChange(index, stops.numberOf(stop), false);
    }
  };
};
