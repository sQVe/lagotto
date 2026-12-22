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
      if (event.key === 'Tab') {
        delete dataset['pointing'];
      }
    },
    { capture: true },
  );
};
