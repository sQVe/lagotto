import type { Selection } from './selection.ts';

interface Context {
  readonly root: HTMLElement;
  readonly signal: AbortSignal;
  readonly selection: Pick<Selection, 'clear' | 'isPicking' | 'selected'>;
  /** Escape was pressed with nothing selected. */
  readonly escaped: () => void;
}

/** Clears what is selected in the diff on Escape, before anything else that Escape does. */
export const watchEscape = ({ root, signal, selection, escaped }: Context): void => {
  // Nothing has the focus once the review is empty, and Escape has to work then too.
  document.addEventListener(
    'keydown',
    (event) => {
      const { target } = event;
      const isInside = target instanceof Node && root.contains(target);
      const isHere = isInside || target === document.body;

      if (event.key !== 'Escape' || !isHere || event.defaultPrevented) {
        return;
      }

      // One thing at a time: first what is selected in the diff, then the selected files.
      if (selection.selected().length > 0 || selection.isPicking()) {
        selection.clear();
      } else {
        escaped();
      }
    },
    { signal },
  );
};
