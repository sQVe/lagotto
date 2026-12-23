const treeKeys = new Set(['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);

const movesInTree = (event: KeyboardEvent) =>
  treeKeys.has(event.key) &&
  event.composedPath().some((item) => item instanceof Element && item.role === 'treeitem');

/**
 * Marks the page while the reviewer works with the pointer. The browser rings an element focused by a
 * script, or any focused element once a key is pressed, and a hotkey would then frame the whole diff.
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
      if (event.key === 'Tab' || movesInTree(event)) {
        delete dataset['pointing'];
      }
    },
    { capture: true },
  );
};
