/** Where a key goes: half a page down or up, or to one of the ends. */
export type Scrolled = 'halfDown' | 'halfUp' | 'start' | 'end';

type Press = Pick<
  KeyboardEvent,
  'altKey' | 'ctrlKey' | 'key' | 'metaKey' | 'repeat' | 'shiftKey' | 'timeStamp'
>;

/** As long as a second letter counts in the shortcuts of the whole page. */
export const longestWait = 1000;

const halves: Readonly<Record<string, Scrolled>> = { d: 'halfDown', u: 'halfUp' };

const modifiers = new Set(['Alt', 'AltGraph', 'CapsLock', 'Control', 'Meta', 'Shift']);

const halfIn = ({ altKey, ctrlKey, key, metaKey, shiftKey }: Press) => {
  const isOther = altKey || metaKey || shiftKey;

  return ctrlKey && !isOther ? halves[key.toLowerCase()] : undefined;
};

/** What a letter without Ctrl means, `isSecond` right after a G. */
const readLetter = (key: string, isShifted: boolean, isSecond: boolean) => {
  if (key === 'g' && isShifted) {
    return 'end';
  }

  if (key === 'g') {
    return isSecond ? 'start' : 'waits';
  }

  // G and D show a definition, as D does alone.
  const isLetter = key !== key.toUpperCase();
  const isMistaken = isSecond && isLetter && key !== 'd';

  return isMistaken ? 'mistaken' : undefined;
};

/**
 * Reads the keys that scroll, for a list that has the focus. G has to be pressed twice, so it answers
 * `waits` after the first one, and `mistaken` when a letter follows that means nothing after it.
 */
export const scrollKeys = (): ((event: Press) => Scrolled | 'waits' | 'mistaken' | undefined) => {
  let first = -Infinity;

  return (event) => {
    const { repeat, timeStamp } = event;
    const key = event.key.toLowerCase();

    if (repeat && key === 'g') {
      return 'waits';
    }

    // Shift comes before the letter that it is for, so it ends nothing.
    if (repeat || modifiers.has(event.key)) {
      return halfIn(event);
    }

    const isSecond = timeStamp - first <= longestWait;
    const isModified = event.altKey || event.metaKey || event.ctrlKey;
    const isLetter = key.length === 1 && !isModified;
    const read = isLetter ? readLetter(key, event.shiftKey, isSecond) : halfIn(event);

    first = read === 'waits' ? timeStamp : -Infinity;

    return read;
  };
};
