import type { FileDiffMetadata } from '@pierre/diffs';

import { pixels } from '../../../kit/style/rowHeights.ts';
import type { Gaps } from '../gaps/gaps.ts';
import { blockKey, isGap } from '../layout/reviewLayout.ts';
import type { Block, Documents } from '../layout/reviewLayout.ts';
import { drawnIn } from '../mounted.ts';
import type { Mounted, MountedBlocks } from '../mounted.ts';
import type { Note, PageRenderer } from '../pages/pageRenderer/pageRenderer.ts';
import { showNotes, showRowMark, tieStart } from '../prose/rowNotes.ts';
import { aroundOf, hiddenLines } from './around.ts';
import type { Comments } from './comments.ts';

interface Context {
  readonly comments: Comments;
  readonly mounted: MountedBlocks;
  readonly blocks: () => readonly Block[];
  readonly documents: Pick<Documents, 'loaded'>;
  readonly gaps: Pick<Gaps, 'partsOf'>;
  readonly renderer: Pick<PageRenderer, 'annotate'>;
}

/** Draws the comments on the pages and rows that are on the page now. */
export interface CommentPainting {
  /** The boxes of a page, also when it finished loading after the layout that it was asked for. */
  readonly notesOn: (asked: Block, diff: FileDiffMetadata) => readonly Note[];
  /** Puts the boxes of comments under the drawn rows of rendered documents. */
  readonly annotateRows: (items: readonly Mounted[]) => void;
  /** Draws the joining lines of pages that do not show them as they are now. */
  readonly mark: (items: readonly Mounted[]) => void;
  /** Other comments are there, or another one is lit up, so every page changes. */
  readonly paint: () => void;
  readonly place: () => void;
  /** Puts the cursor in a comment that was drawn again, or in a new one. */
  readonly focus: () => void;
}

/** How far right of the start of a line its joining line is, clear of the bar of a change. */
const besideBar = 3;

/** Whether a block is a row of a rendered document that shows text. */
const isText = ({ row }: Block) => row !== undefined && !row.gap && row.parts.length > 0;

/** The drawn rows of rendered documents, by file. */
const rowsByFile = (items: readonly Mounted[]) => {
  const drawn = items.filter(({ block }) => block.row !== undefined);

  return Map.groupBy(drawn, ({ block }) => block.index);
};

export const commentPainting = ({
  comments,
  mounted,
  blocks,
  documents,
  gaps,
  renderer,
}: Context): CommentPainting => {
  /** Grows when other comments are there, or another one is lit up. */
  let paintVersion = 1;

  const notesOn = (asked: Block, diff: FileDiffMetadata) => {
    const block = blocks().find((other) => blockKey(other) === blockKey(asked));

    return block ? comments.notesOn(block, diff, aroundOf(blocks(), gaps, block)) : [];
  };

  /** How far right the joining line beside a version starts in the pages of a file. */
  const lineStart = (index: number, version: 'old' | 'new') => {
    const side = (version === 'old' ? '[data-deletions]' : '[data-additions]') + ' [data-line]';

    for (const { block, element } of mounted.values()) {
      const isCode = block.index === index && block.rows !== undefined;
      const drawn = isCode ? drawnIn(mounted, block.page) : undefined;

      if (!drawn) {
        continue;
      }

      const line = drawn.querySelector(side) ?? drawn.querySelector('[data-unified] [data-line]');

      if (line) {
        const edge = element.getBoundingClientRect().left + element.clientLeft;

        return line.getBoundingClientRect().left + besideBar - edge;
      }
    }

    return undefined;
  };

  /** Continues the joining line of a comment past lines that are hidden. */
  const markGap = ({ index, gap = 0 }: Block, element: HTMLElement) => {
    const { hidden } = gaps.partsOf(index, gap);
    const pass = hidden && comments.passes(index, hiddenLines(hidden));

    element.toggleAttribute('data-passed', pass !== undefined);
    element.toggleAttribute('data-faint', pass?.isFaint === true);

    if (pass) {
      element.style.setProperty('--code-start', pixels(lineStart(index, pass.version) ?? 0));
    }
  };

  const markRows = (items: readonly Mounted[]) => {
    const unmarked = items.filter(({ commentMark }) => commentMark !== paintVersion);

    for (const [index, drawn] of rowsByFile(unmarked)) {
      const rows = documents.loaded.get(index)?.visible ?? [];
      const joined = comments.markRows(index, rows);

      for (const item of drawn) {
        const { row } = item.block;

        showRowMark(item.element, row && joined[rows.indexOf(row)]);
        item.commentMark = paintVersion;
      }
    }

    return unmarked.some(({ block }) => block.row !== undefined);
  };

  /** Continues the joining line of a comment past the hidden rows of a rendered document. */
  const markHiddenRows = ({ index }: Block, element: HTMLElement) => {
    if (!element.hasAttribute('data-passed')) {
      return;
    }

    const row = Array.from(mounted.values()).find(
      ({ block }) => block.index === index && isText(block),
    );

    const text = row?.element.querySelector('.rowText');

    if (text) {
      const edge = element.getBoundingClientRect().left + element.clientLeft;

      element.style.setProperty('--code-start', pixels(tieStart(text) - edge));
    }
  };

  const mark = (items: readonly Mounted[]) => {
    let isChanged = markRows(items);

    for (const item of items) {
      const { block, element } = item;
      const drawn = block.rows === undefined ? undefined : drawnIn(mounted, block.page);

      if (drawn && item.commentMark !== paintVersion) {
        comments.paintPage({ index: block.index, root: drawn });
        item.commentMark = paintVersion;
        isChanged = true;
      }

      if (block.page >= 0 && isGap(block)) {
        markGap(block, element);
      } else if (block.row?.gap) {
        markHiddenRows(block, element);
      }
    }

    if (isChanged) {
      const drawn = Array.from(mounted.values());

      const pages = drawn.flatMap(({ block }) => {
        const page = block.rows === undefined ? undefined : drawnIn(mounted, block.page);

        return page ? [{ index: block.index, root: page }] : [];
      });

      const rows = drawn.flatMap(({ block: { index, row }, element }) => {
        const text = element.querySelector<HTMLElement>('.prose');

        return row && text ? [{ index, row, text }] : [];
      });

      comments.paintCharacters(pages, rows);
    }
  };

  const focus = () => {
    const element = comments.restoreFocus();

    if (element) {
      // The new height counts from the next frame on.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          element.scrollIntoView({ block: 'nearest' });
        });
      });
    }
  };

  const annotateRows = (items: readonly Mounted[]) => {
    for (const [index, drawn] of rowsByFile(items)) {
      const notes = comments.notesInRows(index, documents.loaded.get(index)?.visible ?? []);

      for (const { block, element } of drawn) {
        showNotes(element, notes.get(block.row) ?? []);
      }
    }
  };

  const annotate = () => {
    annotateRows(Array.from(mounted.values()));

    for (const { block, slot } of mounted.values()) {
      if (slot?.fileDiff) {
        renderer.annotate(slot, notesOn(block, slot.fileDiff));
      }
    }
  };

  const place = () => {
    comments.keepFocus(annotate);
    focus();
  };

  const paint = () => {
    paintVersion++;
    mark(Array.from(mounted.values()));
  };

  return { notesOn, annotateRows, mark, paint, place, focus };
};
