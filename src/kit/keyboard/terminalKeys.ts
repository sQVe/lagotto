/** Where the last word starts. As in a terminal, only a space ends a word, so a path is one. */
export const startOfWord = (before: string): number => before.search(/\S*\s*$/u);

const letters = new Intl.Segmenter();

/** What each key deletes around the cursor, as lengths before and after it. */
const deletions: Readonly<
  Record<string, (before: string, after: string) => readonly [before: number, after: number]>
> = {
  w: (before) => [before.length - startOfWord(before), 0],
  u: (before) => [before.length, 0],
  d: (_before, after) => {
    const [next] = letters.segment(after);

    return [0, next?.segment.length ?? 0];
  },
};

const isCtrlAlone = ({ altKey, ctrlKey, metaKey, shiftKey }: KeyboardEvent) => {
  const isOther = altKey || metaKey || shiftKey;

  return ctrlKey && !isOther;
};

const goToEnd = (field: HTMLInputElement) => {
  const { length } = field.value;

  field.setSelectionRange(length, length);
  // A new selection does not scroll the field by itself.
  field.scrollLeft = field.scrollWidth;
};

/** Gives every field of one line the keys of a terminal that nothing else needs. */
export const watchTerminalKeys = (): void => {
  document.addEventListener('keydown', (event) => {
    const { target } = event;
    const key = event.key.toLowerCase();
    const deletion = deletions[key];
    const isKnown = deletion !== undefined || key === 'e';
    const isTaken = event.defaultPrevented || event.isComposing;

    if (!isKnown || isTaken || !isCtrlAlone(event)) {
      return;
    }

    if (!(target instanceof HTMLInputElement)) {
      return;
    }

    const { selectionStart: start, selectionEnd: end, value } = target;

    // A checkbox has no cursor.
    if (start === null || end === null) {
      return;
    }

    event.preventDefault();

    if (deletion === undefined) {
      goToEnd(target);

      return;
    }

    // What is selected goes alone, as with Backspace.
    const [before, after] =
      start === end ? deletion(value.slice(0, start), value.slice(end)) : ([0, 0] as const);

    const from = start - before;
    const to = end + after;

    if (from !== to) {
      target.setRangeText('', from, to, 'end');
      target.dispatchEvent(new InputEvent('input', { bubbles: true }));
    }
  });
};
