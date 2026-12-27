interface Row {
  /** What the row is called, on screen and for screen readers. */
  readonly names: readonly string[];
  readonly keys: readonly string[];
  readonly disabled: boolean;
}

interface Typed {
  readonly text: string;
  /** When the last letter came, in milliseconds. */
  readonly at: number;
  /** Whether it is one letter that marked a row, which the reader can have pressed by mistake. */
  readonly isKey: boolean;
}

type Press = Pick<KeyboardEvent, 'key' | 'shiftKey' | 'timeStamp'>;

/** After this pause, a letter starts a new word. */
const longestPause = 500;

const goesOn = (before: Typed | undefined, { timeStamp }: Pick<Press, 'timeStamp'>) =>
  before !== undefined && timeStamp - before.at <= longestPause;

const isNamed = ({ names }: Row, text: string) =>
  names.some((name) => name.toLowerCase().startsWith(text));

const isKeyOf = ({ keys }: Row, { key, shiftKey }: Press) => {
  const pressed = shiftKey ? ['Shift', key.toUpperCase()] : [key.toUpperCase()];

  return keys.join(' ') === pressed.join(' ');
};

/** Finds the first row with that name, from a place in the list and on from its start. */
const findNamed = (rows: readonly Row[], start: number, text: string) => {
  const named = rows.flatMap((row, index) => (isNamed(row, text) ? [{ row, index }] : []));
  const usable = named.filter(({ row }) => !row.disabled);
  // Enter does nothing on a dimmed row, so it is better marked than the row before it.
  const found = usable.length === 0 ? named : usable;

  return (found.find(({ index }) => index >= start) ?? found[0])?.index ?? -1;
};

const hasWord = ({ names }: Row, text: string) =>
  names.some((name) => (' ' + name.toLowerCase()).includes(' ' + text));

const startWord = (rows: readonly Row[], marked: number, press: Press) => {
  const own = rows.findIndex((row) => isKeyOf(row, press));

  if (own !== -1) {
    return own;
  }

  const letter = press.key.toLowerCase();
  const current = rows[marked];
  const start = current && isNamed(current, letter) ? marked + 1 : 0;

  return findNamed(rows, start, letter);
};

/**
 * Tells which row a typed letter marks, or -1 for none. The first letter marks the row that shows it
 * as its key. Otherwise letters mark the row whose short or full name starts with them, and the same
 * letter again marks the next one.
 */
export const typeInMenu = (
  rows: readonly Row[],
  before: Typed | undefined,
  /** The row that is marked now, or -1. */
  marked: number,
  press: Press,
): { readonly typed: Typed; readonly row: number } => {
  const letter = press.key.toLowerCase();
  const earlier = before && goesOn(before, press) ? before.text : '';
  const text = earlier + letter;
  const at = press.timeStamp;

  if (text === letter.repeat(text.length)) {
    const row = startWord(rows, marked, press);

    return { typed: { text, at, isKey: earlier === '' && row !== -1 }, row };
  }

  const row = findNamed(rows, Math.max(marked, 0), text);
  const isKnown = row !== -1 || rows.some((other) => hasWord(other, text));

  if (!isKnown && before?.isKey === true) {
    // No name has a word like that, so these are two keys, as when the first one was wrong.
    return { typed: { text: letter, at, isKey: false }, row: startWord(rows, marked, press) };
  }

  return { typed: { text, at, isKey: false }, row };
};

const isTyped = ({ key, altKey, ctrlKey, metaKey }: KeyboardEvent) => {
  const isModified = altKey || ctrlKey || metaKey;

  return !isModified && key.length === 1;
};

const readRow = (item: Element): Row => ({
  names: [item.querySelector('.menuName')?.textContent ?? '', item.ariaLabel ?? ''],
  keys: Array.from(item.querySelectorAll('.keyHint'), (key) => key.textContent),
  disabled: item.ariaDisabled === 'true',
});

/**
 * Marks the row that typed letters mean. The kit knows only one name of a row, and not its key.
 * Call what it returns when a menu opens, so that no letters carry over from the one before.
 */
export const typeLetters = (menu: HTMLElement, signal: AbortSignal): (() => void) => {
  let typed: Typed | undefined;

  // The page root captures keys before the menu hears them, so this captures above the root.
  globalThis.addEventListener(
    'keydown',
    (event) => {
      const { target } = event;
      const isInside = target instanceof Node && menu.contains(target);

      if (!isInside || event.isComposing || !isTyped(event)) {
        return;
      }

      // Space alone runs the marked row, and otherwise it is part of a name.
      if (event.key === ' ' && !goesOn(typed, event)) {
        return;
      }

      event.preventDefault();
      event.stopImmediatePropagation();

      const items = Array.from(menu.querySelectorAll('[role="menuitem"]'));
      const marked = items.findIndex((item) => item.hasAttribute('data-highlighted'));
      const next = typeInMenu(items.map(readRow), typed, marked, event);

      typed = next.typed;

      if (next.row === -1) {
        return;
      }

      // The kit has no way to mark a row directly, so go there as a reader would. What is marked on
      // screen can be older than the last key, so count from the first row.
      for (const key of ['Home', ...Array.from({ length: next.row }, () => 'ArrowDown')]) {
        target.dispatchEvent(
          new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, composed: true }),
        );
      }
    },
    { signal, capture: true },
  );

  return () => {
    typed = undefined;
  };
};
