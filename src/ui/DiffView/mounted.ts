import type { blockKey, Block } from './layout/reviewLayout.ts';
import type { DiffSlot } from './pages/pageRenderer/pageRenderer.ts';

/** A block that is on the page now. */
export interface Mounted {
  element: HTMLElement;
  block: Block;
  slot?: DiffSlot | undefined;
  controller: AbortController;
  loading?: boolean | undefined;
  top?: number | undefined;
  groupStart?: boolean | undefined;
  codeContinuation?: boolean | undefined;
  cardEnd?: boolean | undefined;
  headerButton?: HTMLButtonElement | undefined;
  expanded?: boolean | undefined;
  /** Measured vertical offsets of stops inside a wrapped page. */
  stopDepths?: Map<number, number> | undefined;
  markedFrom?: number | undefined;
  markedTo?: number | undefined;
  viewedMark?: number | undefined;
  commentMark?: number | undefined;
  /** Its page could not be read, so an error is in its place. */
  failed?: boolean | undefined;
}

export type MountedBlocks = ReadonlyMap<ReturnType<typeof blockKey>, Mounted>;

/** The drawn code of a page, once it is there. */
export const drawnIn = (mounted: MountedBlocks, page: number): ShadowRoot | undefined =>
  mounted.get(page)?.element.querySelector('diffs-container')?.shadowRoot ?? undefined;

/** Whether some of the diff could not be read. Unchanged code that the reader opened does not count. */
export const lacksChanges = (item: Mounted | undefined): boolean =>
  item?.failed === true && item.block.gap === undefined;

/** Whether a page still has the height planned for it, because it is not drawn. */
export const isReserved = (element: HTMLElement): boolean => element.style.height.endsWith('px');
