import { pagesIn } from '../layout/place.ts';
import type { Layout } from '../layout/place.ts';
import { locate } from '../layout/reviewLayout.ts';
import type { Block, Documents, FileEntry } from '../layout/reviewLayout.ts';
import { drawnIn } from '../mounted.ts';
import type { Mounted, MountedBlocks } from '../mounted.ts';
import type { PageCache } from '../pages/pageCache.ts';
import { keptTextOf, textOf } from '../prose/prose.ts';
import type { HeldLine } from '../scroll/heldLine.ts';
import type { ReadingSpot } from '../scroll/readingSpot.ts';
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
  /** The line that stays in place until the reader scrolls. */
  readonly heldLine: () => HeldLine | undefined;
  /** The row of a document that a switch between views put back in place. */
  readonly returned: () => ReadingSpot['returned'];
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
  heldLine,
  returned,
  isOnScreen,
}: Context): {
  readonly placeNow: (holdsCurrent: boolean) => KeptPlace | undefined;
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

  const seenRows = (index: number, from = -Infinity) => {
    const scroll = scrollPosition();
    const view = scroll + node.clientHeight;

    const rows = blocks().flatMap(({ index: own, row, top, height }) => {
      const isSeen = own === index && top + height > scroll && top < view;
      const text = row && isSeen && !row.gap ? keptTextOf(row) : '';

      return text.trim() === '' ? [] : [{ text, top: top - scroll }];
    });

    const next = rows.filter(({ top }) => top >= from);

    return [...next, ...rows.filter(({ top }) => top < from).toReversed()];
  };

  /** The first line of the current change on a page, or the row of a document that is part of it. */
  const currentIn = ({ block, element }: Mounted) => {
    if (block.row) {
      return element.hasAttribute('data-current') ? element : undefined;
    }

    const drawn = block.rows === undefined ? undefined : drawnIn(mounted, block.page);

    return drawn?.querySelector('[data-current]') ?? undefined;
  };

  /** The page that the reader is at a change of, and how far below the top of the screen that is. */
  const findCurrent = () => {
    const { top: edge, bottom } = node.getBoundingClientRect();

    const inOrder = Array.from(mounted.values()).toSorted((a, b) => a.block.top - b.block.top);
    // Inside a long change, go on from the row that a switch put back before.
    const back = returned();
    const isBack = ({ block: { row } }: Mounted) => row !== undefined && row === back;
    const nextFirst = [...inOrder.filter(isBack), ...inOrder];

    for (const item of nextFirst) {
      const { block } = item;
      const top = currentIn(item)?.getBoundingClientRect().top;

      if (top !== undefined && top >= edge && top < bottom) {
        return { block, top: top - edge };
      }
    }

    // A long change starts above the screen, so go on from the line that a switch held before.
    const held = heldLine();

    const block = blocks().find(
      ({ page, rows }) => rows !== undefined && page === held?.place.page,
    );

    return held && block && { block, top: held.top };
  };

  /** The file of the current change, and its lines or rows from that change on. */
  const currentPlace = () => {
    const current = findCurrent();

    if (!current) {
      return undefined;
    }

    if (current.block.row) {
      const from = current.block.top - scrollPosition();
      const rows = seenRows(current.block.index, from);

      return rows.length === 0 ? undefined : { block: current.block, lines: [], rows };
    }

    const lines = seenLines(current.block.index);
    // The room above the text of a line is a part of it.
    const next = lines.findIndex((line) => line.top >= current.top - 1);

    return next === -1
      ? undefined
      : {
          block: current.block,
          lines: [...lines.slice(next), ...lines.slice(0, next).toReversed()],
          rows: [],
        };
  };

  const placeNow = (holdsCurrent: boolean): KeptPlace | undefined => {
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

    const shown = below.filter(({ top }) => top > 0 && top < node.clientHeight);
    const current = holdsCurrent ? currentPlace() : undefined;

    if (current) {
      const { file: own, index: place, page: number } = current.block;

      return {
        index: place,
        isInside: true,
        past: scroll - (starts().get(place) ?? 0),
        page: Math.max(0, number - pagesIn(own, layout()).first),
        lines: current.lines,
        rows: current.rows,
        below: shown,
      };
    }

    return {
      index,
      isInside,
      past: scroll - (starts().get(index) ?? 0),
      page: Math.max(0, page - pagesIn(file, layout()).first),
      lines: isInside ? seenLines(index) : [],
      rows: isInside && documents.rendered.has(index) ? seenRows(index) : [],
      below: shown,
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
