import { pagesIn } from '../layout/place.ts';
import type { Layout } from '../layout/place.ts';
import { locate } from '../layout/reviewLayout.ts';
import type { Block, Documents, FileEntry } from '../layout/reviewLayout.ts';
import { drawnIn } from '../mounted.ts';
import type { MountedBlocks } from '../mounted.ts';
import type { PageCache } from '../pages/pageCache.ts';
import { textOf } from '../prose/prose.ts';
import type { HeldLine } from '../scroll/heldLine.ts';
import { readLines, seenOn } from '../scroll/sameLine.ts';
import type { SeenLine } from '../scroll/sameLine.ts';
import type { KeptPlace, KeptReview } from './kept.ts';

interface Context {
  readonly node: HTMLElement;
  readonly files: readonly FileEntry[];
  /** The files that could not be drawn as documents. */
  readonly failed: ReadonlySet<number>;
  readonly documents: Pick<Documents, 'loaded' | 'rendered'>;
  readonly mounted: MountedBlocks;
  readonly cache: Pick<PageCache, 'peek'>;
  readonly blocks: () => Block[];
  readonly starts: () => ReadonlyMap<number, number>;
  readonly layout: () => Layout;
  readonly scrollPosition: () => number;
  readonly lineAtTop: () => HeldLine | undefined;
  readonly isOnScreen: (element: Element) => boolean;
}

/** Says where the reader is and what they opened, for a newer version of the review. */
export const seenPlace = ({
  node,
  files,
  failed,
  documents,
  mounted,
  cache,
  blocks,
  starts,
  layout,
  scrollPosition,
  lineAtTop,
  isOnScreen,
}: Context): {
  readonly placeNow: () => KeptPlace | undefined;
  readonly documentsNow: () => Pick<KeptReview, 'rendered' | 'openedRows'>;
} => {
  const seenLines = (index: number) => {
    const { top, bottom } = node.getBoundingClientRect();
    const atTop = lineAtTop();

    // The held line knows which of its wrapped rows is at the top.
    const atHeldRow = (seen: SeenLine, { page, side, line }: HeldLine['place']) => {
      const isSameSide = atTop?.place.page === page && atTop.place.side === side;

      return isSameSide && atTop.place.line === line
        ? { ...seen, offset: atTop.offset, top: atTop.top }
        : seen;
    };

    return Array.from(mounted.values())
      .flatMap(({ block, element }) => {
        const isOwn = block.index === index && block.rows !== undefined && isOnScreen(element);
        const drawn = isOwn ? drawnIn(mounted, block.page) : undefined;
        const text = cache.peek(block.page);

        const lines =
          drawn && text !== undefined ? seenOn(drawn, readLines(text), { top, bottom }) : [];

        return lines.map(({ line, ...seen }) => {
          const place = { page: block.page, side: seen.side, line };

          return atHeldRow(seen, place);
        });
      })
      .toSorted((a, b) => a.top - b.top);
  };

  const seenRows = (index: number) => {
    const scroll = scrollPosition();
    const view = scroll + node.clientHeight;

    return blocks().flatMap(({ index: own, row, top, height }) => {
      const isSeen = own === index && top + height > scroll && top < view;
      const text = row && isSeen && !row.gap ? textOf(row) : '';

      return text.trim() === '' ? [] : [{ text, top: top - scroll }];
    });
  };

  const placeNow = () => {
    const all = blocks();
    const scroll = scrollPosition();
    const block = all[locate(all, scroll)];

    if (!block) {
      return undefined;
    }

    const { index, file } = block;
    const isInside = block.page >= 0;

    // Lines that the reader opened have numbers after all pages of the diff.
    const code = all
      .slice(all.indexOf(block))
      .find((other) => other.rows !== undefined && other.gap === undefined);

    const page = code?.index === index ? code.page : Infinity;
    const below = Array.from(starts(), ([other, start]) => ({ index: other, top: start - scroll }));

    return {
      index,
      isInside,
      past: scroll - (starts().get(index) ?? 0),
      page: Math.max(0, page - pagesIn(file, layout()).first),
      lines: isInside ? seenLines(index) : [],
      rows: isInside && documents.rendered.has(index) ? seenRows(index) : [],
      below: below.filter(({ top }) => top > 0 && top < node.clientHeight),
    };
  };

  const documentsNow = () => {
    const canTurn = Array.from(files.entries()).filter(
      ([index, { markdown, image }]) => (markdown ?? image) === true && !failed.has(index),
    );

    const openedRows = Array.from(documents.loaded).map(([index, { rows, expanded }]) => {
      const texts = Array.from(expanded).flatMap((place) => {
        const row = rows[place];

        return row && !row.changed ? textOf(row) : [];
      });

      return [index, new Set(texts)] as const;
    });

    return {
      rendered: new Map(canTurn.map(([index]) => [index, documents.rendered.has(index)])),
      openedRows: new Map(openedRows.filter(([, texts]) => texts.size > 0)),
    };
  };

  return { placeNow, documentsNow };
};
