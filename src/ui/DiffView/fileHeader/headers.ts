import type { ShownLines } from '../arranging/shownLines.ts';
import type { Block, Documents } from '../layout/reviewLayout.ts';
import type { Mounted, MountedBlocks } from '../mounted.ts';
import type { PartMarks } from '../partMarks/partMarks.ts';
import { attachHeader, showViewed } from './fileHeader.ts';
import type { FileStates } from './fileStates.ts';

type State = Parameters<typeof attachHeader>[2];

interface Context {
  readonly mounted: MountedBlocks;
  readonly documents: Pick<Documents, 'loaded' | 'rendered'>;
  /** The files whose preview cannot be drawn. */
  readonly failed: ReadonlySet<number>;
  readonly states: Pick<FileStates, 'isLast' | 'isViewed' | 'isWaiting' | 'of'>;
  readonly shown: Pick<ShownLines, 'of' | 'report'>;
  readonly leftIn: PartMarks['left'];
  readonly whitespaceOf: (index: number) => State['whitespace'];
  readonly position: (block: Block, item: Mounted) => void;
  readonly report: {
    readonly view: (index: number) => void;
    readonly review: (index: number) => void;
    readonly putOff: (index: number) => void;
    readonly whitespace: (index: number) => void;
  };
  readonly actions: Pick<State, 'switchMode' | 'turnWhole'>;
}

/** Draws the headers of the files, and keeps them up to date. */
export interface FileHeaders {
  readonly attach: (block: Block, element: HTMLElement) => void;
  readonly refresh: (index: number) => void;
  /** Says in every header whether its file is viewed, and which version it has. */
  readonly refreshStates: () => void;
  readonly focusedIn: (index: number) => Element | null;
  /** Puts the focus on the control that had it before the header was drawn again. */
  readonly restoreFocus: (index: number, focused: Element | null) => void;
}

export const fileHeaders = ({
  mounted,
  documents,
  failed,
  states,
  shown,
  leftIn,
  whitespaceOf,
  position,
  report,
  actions,
}: Context): FileHeaders => {
  const itemOf = (index: number) => mounted.get(-1 - index);

  const stateOf = (index: number): State => ({
    ...actions,
    rendered: documents.rendered.has(index),
    failed: failed.has(index),
    hidden: documents.loaded.get(index)?.rows.some((row) => row.hidden) ?? false,
    shown: shown.of(index),
    viewed: states.isViewed(index),
    state: states.of(index),
    waiting: states.isWaiting(index),
    last: states.isLast(index),
    left: leftIn(index),
    whitespace: whitespaceOf(index),
    view: report.view,
    turnReview: report.review,
    putOff: report.putOff,
    turnWhitespace: report.whitespace,
  });

  const focusedIn = (index: number) => itemOf(index)?.element.querySelector(':focus') ?? null;

  const restoreFocus = (index: number, focused: Element | null) => {
    if (focused) {
      const mode = focused.getAttribute('value');
      const own = ['.fileHeader', '.checkbox > input'].find((name) => focused.matches(name));
      const other = mode === null ? '[aria-pressed=true]' : `button[value="${CSS.escape(mode)}"]`;
      const selector = own ?? other;

      itemOf(index)?.element.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
    }
  };

  return {
    attach(block, element): void {
      attachHeader(block, element, stateOf(block.index));
      shown.report([block.index]);
    },
    refresh(index): void {
      shown.report([index]);
      const item = itemOf(index);

      if (!item) {
        return;
      }

      const focused = focusedIn(index);

      item.element.replaceChildren();
      item.headerButton = undefined;
      item.expanded = undefined;
      attachHeader(item.block, item.element, stateOf(index));
      position(item.block, item);
      restoreFocus(index, focused);
    },
    refreshStates(): void {
      for (const { block, element } of mounted.values()) {
        if (block.page < 0) {
          showViewed(element, stateOf(block.index));
        }
      }
    },
    focusedIn,
    restoreFocus,
  };
};

/** Calls back when the header of a file is clicked. */
export const watchHeaders = (
  root: HTMLElement,
  signal: AbortSignal,
  click: (index: number) => void,
): void => {
  root.addEventListener(
    'click',
    (event) => {
      const button = event.target instanceof Element ? event.target.closest('button') : null;

      if (button?.dataset.file !== undefined) {
        click(Number(button.dataset.file));
      }
    },
    { signal },
  );
};
