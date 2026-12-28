import { afterEach, expect, test, vi } from 'vitest';

import { startOfWord, watchTerminalKeys } from './terminalKeys.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

class FakeField extends EventTarget {
  value: string;
  selectionStart: number | null;
  selectionEnd: number | null;

  constructor(value: string, start: number | null, end = start) {
    super();
    this.value = value;
    this.selectionStart = start;
    this.selectionEnd = end;
  }

  setSelectionRange(start: number, end: number) {
    this.selectionStart = start;
    this.selectionEnd = end;
  }

  /** What the browser does for a command: takes the selection, or else one character. */
  remove(isForward: boolean) {
    const start = this.selectionStart ?? 0;
    const end = this.selectionEnd ?? 0;
    const isEmpty = start === end;
    const from = isEmpty && !isForward ? Math.max(0, start - 1) : start;
    const to = isEmpty && isForward ? end + 1 : end;

    this.value = this.value.slice(0, from) + this.value.slice(to);
    this.setSelectionRange(from, from);
  }
}

/** Presses a key in a field, and shows the text with a bar where the cursor is. */
const press = (field: FakeField, key: string, held: Partial<KeyboardEvent> = {}) => {
  const page = Object.assign(new EventTarget(), {
    execCommand: (command: string) => {
      field.remove(command === 'forwardDelete');
    },
  });

  vi.stubGlobal('document', page);
  vi.stubGlobal('HTMLInputElement', FakeField);
  watchTerminalKeys();

  const event = Object.assign(new Event('keydown', { cancelable: true }), {
    key,
    ctrlKey: true,
    altKey: false,
    metaKey: false,
    shiftKey: false,
    isComposing: false,
    ...held,
  });

  Object.defineProperty(event, 'target', { value: field });
  page.dispatchEvent(event);

  const at = field.selectionStart ?? 0;

  return {
    text: field.value.slice(0, at) + '|' + field.value.slice(at),
    taken: event.defaultPrevented,
  };
};

test.each([
  ['a word', 'one two', 4],
  ['a path as one word', 'see src/app/main.ts', 4],
  ['the spaces after a word', 'one two  ', 4],
  ['the only word', 'one', 0],
  ['nothing', '', 0],
])('a word starts after the space before it: %s', (_name, before, start) => {
  expect(startOfWord(before)).toBe(start);
});

test.each([
  ['Ctrl+W deletes the word before the cursor', 'w', 'one | three'],
  ['Ctrl+W works with Caps Lock', 'W', 'one | three'],
  ['Ctrl+U deletes back to the start', 'u', '| three'],
  ['Ctrl+D deletes the next character', 'd', 'one two|three'],
  ['Ctrl+E goes to the end', 'e', 'one two three|'],
])('%s', (_name, key, text) => {
  expect(press(new FakeField('one two three', 7), key)).toEqual({ text, taken: true });
});

test.each(['w', 'u'])('Ctrl+%s at the start changes nothing', (key) => {
  expect(press(new FakeField('one', 0), key)).toEqual({ text: '|one', taken: true });
});

test.each(['w', 'u', 'd'])('Ctrl+%s deletes only what is selected', (key) => {
  expect(press(new FakeField('one two three', 4, 6), key).text).toBe('one |o three');
});

test.each([
  ['a letter alone', 'w', { ctrlKey: false }],
  ['Ctrl+Shift', 'w', { shiftKey: true }],
  ['AltGr, which comes with Ctrl on some keyboards', 'e', { altKey: true }],
  ['a key of an input method', 'w', { isComposing: true }],
  ['another key', 'k', {}],
])('leaves %s alone', (_name, key, held) => {
  const kept = { text: 'one two| three', taken: false };

  expect(press(new FakeField('one two three', 7), key, held)).toEqual(kept);
});

test('leaves a field without a text cursor alone, such as a checkbox', () => {
  expect(press(new FakeField('on', null), 'w')).toEqual({ text: '|on', taken: false });
});
