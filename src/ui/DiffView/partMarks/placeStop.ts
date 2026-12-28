import { closestCode, numberOf, stretchesIn } from '../arranging/quietDiff.ts';
import type { Gaps } from '../gaps/gaps.ts';
import type { Layout, Spot } from '../layout/place.ts';
import type { Block } from '../layout/reviewLayout.ts';
import type { StopList } from '../layout/stopList.ts';
import type { Stop } from '../layout/stops.ts';
import type { PageCache } from '../pages/pageCache.ts';
import type { PageRenderer } from '../pages/pageRenderer/pageRenderer.ts';
import { isChanged, linesOn, readRows } from './changedRows.ts';

interface Context {
  readonly blocks: () => readonly Block[];
  readonly layout: () => Layout;
  readonly gaps: Gaps;
  readonly cache: Pick<PageCache, 'load'>;
  readonly diffOf: PageRenderer['diffOf'];
  readonly stops: Pick<StopList, 'at'>;
}

/** Finds the change that a line is in, or nothing when the line did not change. */
export const placeStop =
  ({ blocks, layout, gaps, cache, diffOf, stops }: Context) =>
  async (index: number, { side, line }: Spot): Promise<Stop | undefined> => {
    const own = stretchesIn(blocks(), index, layout(), gaps);
    const place = closestCode(own, side, line);
    const block = blocks().find(({ page, rows }) => rows !== undefined && page === place?.page);

    if (!place || !block || numberOf(own, place) !== line) {
      return undefined;
    }

    const rows = readRows(diffOf(block, await cache.load(block.page)), layout());
    const found = linesOn(rows, side)[place.line];

    return found && isChanged(found) ? stops.at({ block, row: found.row }) : undefined;
  };
