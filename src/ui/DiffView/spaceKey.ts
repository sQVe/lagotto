export const typing: string = [
  'input:not([type="checkbox"], [type="radio"], [type="button"])',
  'textarea',
  'select',
  '[contenteditable]:not([contenteditable="false"])',
].join(',');

const popup = 'dialog, [role="dialog"], [role="menu"], [role="listbox"]';

// A folder that the reader went to opens with Space. A file in the tree has no use for it.
const control = [
  'button:not([role="treeitem"])',
  'input',
  'a[href]',
  'summary',
  '[role="button"]',
  '[data-on-folder]',
].join(',');

export const holds = (event: Event, selector: string): boolean =>
  event.composedPath().some((item) => item instanceof Element && item.matches(selector));

/** Whether a key is for a field, a menu or a dialog. */
export const isForField = (event: KeyboardEvent): boolean =>
  holds(event, typing) || holds(event, popup);

/**
 * Whether the focused element needs Space for itself. A control does only when the keyboard reached
 * it, because after a click the button still has the focus.
 */
const isTaken = (event: KeyboardEvent) => {
  const pointing = 'pointing' in document.documentElement.dataset;

  const reached = !pointing && holds(event, control);

  return isForField(event) || reached;
};

const modifiers = ['Control', 'Meta', 'Alt'] as const;

export const isPlainSpace = (event: KeyboardEvent): boolean => {
  const modified = event.shiftKey || modifiers.some((key) => event.getModifierState(key));

  return event.key === ' ' && !modified && !event.isComposing;
};

/** Marks a diff that is beside the main one. */
const asideMark = 'data-aside';

/**
 * Calls back once each time Space is pressed for a diff. One beside the main diff takes only what is
 * pressed inside it, and the main one takes the rest.
 */
export const watchSpace = (
  press: () => void,
  { root, aside, signal }: { root: HTMLElement; aside: boolean; signal: AbortSignal },
): void => {
  document.addEventListener(
    'keydown',
    (event) => {
      const isAside = holds(event, '[' + asideMark + ']');
      const isOwn = aside ? event.composedPath().includes(root) : !isAside;

      if (!isPlainSpace(event) || !isOwn || isTaken(event)) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();

      if (!event.repeat) {
        press();
      }
    },
    { signal, capture: true },
  );
};
