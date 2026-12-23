const typing = [
  'input:not([type="checkbox"], [type="radio"], [type="button"])',
  'textarea',
  'select',
  '[contenteditable]:not([contenteditable="false"])',
].join(',');

const popup = 'dialog, [role="dialog"], [role="menu"], [role="listbox"]';
const control = 'button, input, a[href], summary, [role="button"], [role="treeitem"]';

const holds = (event: Event, selector: string) =>
  event.composedPath().some((item) => item instanceof Element && item.matches(selector));

/**
 * Whether the focused element needs Space for itself. A control does only when the keyboard reached
 * it, because after a click the button still has the focus.
 */
const isTaken = (event: KeyboardEvent) => {
  const pointing = 'pointing' in document.documentElement.dataset;

  const reached = !pointing && holds(event, control);

  return holds(event, typing) || holds(event, popup) || reached;
};

const modifiers = ['Control', 'Meta', 'Alt'] as const;

const isPlainSpace = (event: KeyboardEvent) => {
  const modified = modifiers.some((key) => event.getModifierState(key));

  return event.key === ' ' && !modified && !event.isComposing;
};

/** Calls back once each time Space is pressed for the review, alone or with Shift. */
export const watchSpace = (press: (withShift: boolean) => void, signal: AbortSignal): void => {
  document.addEventListener(
    'keydown',
    (event) => {
      if (!isPlainSpace(event) || isTaken(event)) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();

      if (!event.repeat) {
        press(event.shiftKey);
      }
    },
    { signal, capture: true },
  );
};
