import { hasRules } from '../../../core/codeLinks/languages.ts';
import type { Gaps } from '../gaps/gaps.ts';
import type { LaidOut } from '../layout/laidOut.ts';
import { blockKey, windowBlocks } from '../layout/reviewLayout.ts';
import type { Block, FileEntry } from '../layout/reviewLayout.ts';
import type { MountedBlocks } from '../mounted.ts';
import type { PageCache } from './pageCache.ts';
import type { PageRenderer } from './pageRenderer/pageRenderer.ts';

interface View {
  readonly top: number;
  readonly height: number;
}

type Direction = 1 | -1;

interface Context {
  readonly signal: AbortSignal;
  readonly node: HTMLElement;
  readonly files: readonly FileEntry[];
  readonly drawGaps: (index: number) => void;
  readonly laid: Pick<LaidOut, 'plan'>;
  readonly mounted: MountedBlocks;
  readonly cache: Pick<PageCache, 'peek'>;
  readonly renderer: Pick<PageRenderer, 'hasRendered'>;
  readonly gaps: Pick<Gaps, 'follow' | 'isAsking' | 'readScopes'>;
  /** The page of the comment being written, which stays drawn. */
  readonly writtenPage: () => Block | undefined;
}

/** Decides what to draw around the screen, and what to read before it comes near. */
export interface NeededPages {
  /** The header of the file at the top first, then what to draw, from the top down. */
  readonly collect: (visible: Block, view: View, direction: Direction) => ReadonlySet<Block>;
  /** Says whether code in view, or what its hidden lines say, is still being read. */
  readonly unreadIn: (needed: ReadonlySet<Block>, view: View) => () => boolean;
  /**
   * Reads what hidden lines say before they come near, because a row that changes in view flashes.
   * What is behind can move the code in view, so it waits until the scroll stops.
   */
  readonly followGaps: (needed: ReadonlySet<Block>, direction: Direction) => void;
  readonly close: () => void;
}

const immediateOverscan = { behind: 240, ahead: 240, maxCodeRows: 360 };

export const overscan = { behind: 600, ahead: 1600, maxCodeRows: 480 };
const idleDelay = 120;
/** How many files to read the old version of before they come near the screen. */
const filesAhead = { onward: 60, back: 20 };

export const isNear = ({ top, height }: Block, view: View): boolean =>
  top < view.top + view.height + overscan.ahead && top + height > view.top - overscan.ahead;

export const neededPages = ({
  signal,
  node,
  files,
  drawGaps,
  laid,
  mounted,
  cache,
  renderer,
  gaps,
  writtenPage,
}: Context): NeededPages => {
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let lastScroll = 0;

  // While a page is loading, the next draw can come long after the reader scrolls on.
  node.addEventListener(
    'scroll',
    () => {
      lastScroll = performance.now();
    },
    { signal, passive: true },
  );

  const whenIdle = (read: () => void) => {
    const check = () => {
      const remaining = idleDelay - (performance.now() - lastScroll);

      if (remaining > 0) {
        idleTimer = setTimeout(check, remaining);
      } else {
        read();
      }
    };

    idleTimer = setTimeout(check, idleDelay);
  };

  const isRead = ({ page }: Block) => renderer.hasRendered(page) || cache.peek(page) !== undefined;

  const isPageUnread = (block: Block): boolean => {
    const item = mounted.get(blockKey(block));

    return item ? item.loading === true : !isRead(block);
  };

  return {
    collect(visible, view, direction): ReadonlySet<Block> {
      const { blocks } = laid.plan;
      const viewSpec = { ...view, direction };
      const immediate = windowBlocks(blocks, viewSpec, immediateOverscan);
      const wide = windowBlocks(blocks, viewSpec, overscan);
      const needed = new Set<Block>([visible]);
      let first = immediate.first;
      let last = immediate.last;

      const canDraw = (index: number) => {
        const block = blocks[index];

        if (!block) {
          return false;
        }

        return block.rows === undefined || mounted.has(blockKey(block)) || isRead(block);
      };

      // Stops at the first page that is not read, so what is drawn has no holes.
      while (first > wide.first && canDraw(first - 1)) {
        first--;
      }

      while (last < wide.last && canDraw(last + 1)) {
        last++;
      }

      const inUse = writtenPage();
      const isAbove = inUse !== undefined && inUse.top < (blocks[first]?.top ?? 0);

      // Its place in the list says where it goes, so what is held above comes first.
      if (isAbove) {
        needed.add(inUse);
      }

      for (const block of blocks.slice(first, last + 1)) {
        needed.add(block);
      }

      if (inUse) {
        needed.add(inUse);
      }

      return needed;
    },
    unreadIn(needed, { top, height }): () => boolean {
      const inView = Array.from(needed).filter(
        (block) => block.top < top + height && block.top + block.height > top,
      );

      const code = inView.filter(({ rows }) => rows !== undefined);
      const partial = inView.filter(({ rows, gap }) => rows !== undefined || gap !== undefined);

      return () => code.some(isPageUnread) || partial.some(({ index }) => gaps.isAsking(index));
    },
    followGaps(needed, direction): void {
      const code = Array.from(needed).filter(
        ({ rows, gap }) => rows !== undefined || gap !== undefined,
      );

      const near = new Set(code.map(({ index }) => index));
      const order = laid.plan.headers.map(({ index }) => index);

      const places = Array.from(near, (index) => order.indexOf(index)).filter(
        (place) => place >= 0,
      );

      const first = Math.min(...places);
      const last = Math.max(...places);

      const above = (count: number) => order.slice(Math.max(0, first - count), first).toReversed();
      const below = (count: number) => order.slice(last + 1, last + 1 + count);
      const isDown = direction > 0;
      const { onward, back } = filesAhead;

      clearTimeout(idleTimer);

      if (places.length === 0) {
        gaps.follow(near);

        return;
      }

      const ahead = isDown ? below(onward) : above(onward);

      gaps.follow(near, ahead);

      whenIdle(() => {
        if (!signal.aborted) {
          const behind = isDown ? above(back) : below(back);

          gaps.follow(near, [...ahead, ...behind]);

          // Parsing ahead would hold up the pages the reader is scrolling through.
          for (const index of near) {
            const file = files[index];

            if (file && hasRules(file.path)) {
              gaps.readScopes(index, drawGaps);
            }
          }
        }
      });
    },
    close(): void {
      clearTimeout(idleTimer);
    },
  };
};
