import { holds, typing } from '../spaceKey.ts';

interface Context {
  readonly diff: HTMLElement;
  readonly signal: AbortSignal;
  /** Copies what is selected in the diff, and says whether there was any. */
  readonly copy: () => boolean;
}

/** The diffs in which something is selected. The reader selected in the last one last. */
const chosen = new Set<HTMLElement>();

const latest = () => Array.from(chosen).at(-1);

/** Has to know each time that the reader selected in a diff, or that nothing is selected there. */
export const noteSelection = (diff: HTMLElement, isSelected: boolean): void => {
  chosen.delete(diff);

  if (isSelected) {
    chosen.add(diff);
  }
};

/** The diff to read the selection from: the one with the focus, or else the latest. */
export const chosenDiff = (): HTMLElement | undefined =>
  Array.from(chosen).find((diff) => diff.contains(document.activeElement)) ?? latest();

const isCopy = ({ ctrlKey, metaKey, key }: KeyboardEvent) => {
  const isModified = ctrlKey || metaKey;

  return isModified && key.toLowerCase() === 'c';
};

// An open menu has no use for the key, unlike for Space.
const isForBrowser = (event: KeyboardEvent) =>
  holds(event, typing) || holds(event, 'dialog, [role="dialog"]');

/**
 * Whether the browser has text to copy. Text that stays selected in an input without the focus
 * counts as collapsed, and the browser does not copy it. In a comment it does count.
 */
const hasOwnText = () => {
  const text = document.getSelection();
  const isInPage = text !== null && !text.isCollapsed;

  return isInPage && String(text).trim() !== '';
};

/**
 * Has to run each time the reader selected in a diff, or Ctrl+C copies text that the browser
 * selected before. In a comment with the focus, the cursor would jump to the start.
 */
export const dropOwnText = (): void => {
  if (document.activeElement?.matches(typing) !== true) {
    document.getSelection()?.removeAllRanges();
  }
};

/**
 * Copies what is selected in a diff on Ctrl+C, also after a click on a button took the focus. A diff
 * with the focus goes first, and then the one that the reader selected in last.
 */
export const watchCopy = ({ diff, signal, copy }: Context): void => {
  const press = (event: KeyboardEvent) => {
    const isFree = isCopy(event) && !event.defaultPrevented && !isForBrowser(event);

    if (isFree && !hasOwnText() && copy()) {
      event.preventDefault();
    }
  };

  diff.addEventListener('keydown', press, { signal });

  // The window hears a key after the right-click menu, which copies for itself.
  globalThis.addEventListener(
    'keydown',
    (event) => {
      const isLatest = (latest() ?? diff) === diff;

      if (isLatest) {
        press(event);
      }
    },
    { signal },
  );
};
