import type { Selection } from './selection.ts';

interface Context {
  readonly root: HTMLElement;
  /** Whether it is beside another diff, which then takes Escape when nothing has the focus. */
  readonly aside: boolean;
  readonly signal: AbortSignal;
  readonly selection: Pick<Selection, 'clear' | 'isPicking' | 'selected'>;
  readonly buttons: {
    /** Takes the buttons of a clicked change away, and says whether there were any. */
    readonly leave: () => boolean;
  };
  /** Escape was pressed with nothing to let go of. */
  readonly escaped: () => void;
}

/** Clears what is selected in the diff on Escape, before anything else that Escape does. */
export const watchEscape = ({
  root,
  aside,
  signal,
  selection,
  buttons,
  escaped,
}: Context): void => {
  // Nothing has the focus once the review is empty, and Escape has to work then too.
  document.addEventListener(
    'keydown',
    (event) => {
      const { target } = event;
      const isInside = target instanceof Node && root.contains(target);
      const isNowhere = target === document.body && !aside;
      const isHere = isInside || isNowhere;

      if (event.key !== 'Escape' || !isHere || event.defaultPrevented) {
        return;
      }

      // One thing at a time: first what is selected in the diff, then the selected files.
      if (selection.selected().length > 0 || selection.isPicking()) {
        selection.clear();
      } else if (!buttons.leave()) {
        escaped();
      }
    },
    { signal },
  );
};
