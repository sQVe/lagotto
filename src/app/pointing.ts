const treeKeys = new Set(['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);

// Caps Lock changes the letter that a key types.
const listKeys = new Set([...treeKeys, 'j', 'k', 'J', 'K']);

const isIn = (event: Event, selector: string) =>
  event.composedPath().some((item) => item instanceof Element && item.matches(selector));

/** Whether the key moves the focus between rows, which then has to show. */
const movesInList = (event: KeyboardEvent) => {
  const { key } = event;
  const inTree = treeKeys.has(key) && isIn(event, '[role="treeitem"]');
  const isOther = event.shiftKey && key.length === 1;
  const inList = listKeys.has(key) && !isOther && isIn(event, '.matchList, .besideList');
  const entersList = key === 'ArrowDown' && isIn(event, '.textQuery');

  return inTree || inList || entersList;
};

/**
 * Marks the page while the reviewer works with the pointer. The browser rings an element focused by a
 * script, or any focused element once a key is pressed, and a hotkey would then frame the whole diff.
 * The mark says `typed` once a key came after the last press.
 */
export const watchPointing = (): void => {
  const { dataset } = document.documentElement;

  document.addEventListener(
    'pointerdown',
    () => {
      dataset['pointing'] = '';
    },
    { capture: true },
  );

  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Tab' || movesInList(event)) {
        delete dataset['pointing'];
      } else if ('pointing' in dataset) {
        dataset['pointing'] = 'typed';
      }
    },
    { capture: true },
  );
};
