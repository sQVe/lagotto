/** Where the last word starts. As in a terminal, only a space ends a word, so a path is one. */
export const startOfWord = (before: string): number => {
  let start = before.trimEnd().length;

  while (start > 0 && /\S/u.test(before.charAt(start - 1))) {
    start--;
  }

  return start;
};

/** Keys and Backspace scroll a field to the cursor, but a command that a script runs does not. */
const showCursor = (field: HTMLInputElement) => {
  const pen = document.createElement('canvas').getContext('2d');

  if (!pen) {
    return;
  }

  pen.font = getComputedStyle(field).font;

  const { width } = pen.measureText(field.value.slice(0, field.selectionStart ?? 0));

  if (width < field.scrollLeft) {
    field.scrollLeft = Math.max(0, width - field.clientWidth / 2);
  }
};

/** Only the browser itself can delete so that its undo and redo still give the right text. */
const run = (field: HTMLInputElement, command: 'delete' | 'forwardDelete') => {
  document.execCommand(command);
  showCursor(field);
};

/** Deletes back to a place, or only what is selected, as Backspace does. */
const deleteBack = (field: HTMLInputElement, startIn: (before: string) => number) => {
  const { selectionStart, selectionEnd, value } = field;

  if (selectionStart !== null && selectionStart === selectionEnd) {
    field.setSelectionRange(startIn(value.slice(0, selectionStart)), selectionStart);
  }

  run(field, 'delete');
};

const acts: Readonly<Record<string, (field: HTMLInputElement) => void>> = {
  w: (field) => {
    deleteBack(field, startOfWord);
  },
  u: (field) => {
    deleteBack(field, () => 0);
  },
  d: (field) => {
    run(field, 'forwardDelete');
  },
  e: (field) => {
    const { length } = field.value;

    field.setSelectionRange(length, length);
    // A new selection does not scroll the field by itself.
    field.scrollLeft = field.scrollWidth;
  },
};

const isCtrlAlone = ({ altKey, ctrlKey, metaKey, shiftKey }: KeyboardEvent) => {
  const isOther = altKey || metaKey || shiftKey;

  return ctrlKey && !isOther;
};

/** Gives every field of one line the keys of a terminal that nothing else needs. */
export const watchTerminalKeys = (): void => {
  document.addEventListener('keydown', (event) => {
    const { target } = event;
    const act = acts[event.key.toLowerCase()];
    const isTaken = event.defaultPrevented || event.isComposing;

    if (!act || isTaken || !isCtrlAlone(event)) {
      return;
    }

    // A checkbox is an input too, but has no cursor.
    if (target instanceof HTMLInputElement && target.selectionStart !== null) {
      event.preventDefault();
      act(target);
    }
  });
};
