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

  setRangeText(text: string, start: number, end: number) {
    this.value = this.value.slice(0, start) + text + this.value.slice(end);
    this.setSelectionRange(start + text.length, start + text.length);
  }
}

/** Presses a key in a field, and shows the text with a bar where the cursor is. */
const press = (field: FakeField, key: string, held: Partial<KeyboardEvent> = {}) => {
  const page = new EventTarget();
  const told: string[] = [];

  field.addEventListener('input', () => {
    told.push(field.value);
  });

  vi.stubGlobal('document', page);
  vi.stubGlobal('HTMLInputElement', FakeField);
  vi.stubGlobal('InputEvent', Event);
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
    told,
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
])('%s, and the page hears of it', (_name, key, text) => {
  const told = [text.replace('|', '')];

  expect(press(new FakeField('one two three', 7), key)).toEqual({ text, taken: true, told });
});

test('Ctrl+E goes to the end', () => {
  const atEnd = { text: 'one two three|', taken: true, told: [] };

  expect(press(new FakeField('one two three', 7), 'e')).toEqual(atEnd);
});

test('Ctrl+D deletes a sign of several characters whole', () => {
  expect(press(new FakeField('a👩‍💻b', 1), 'd').text).toBe('a|b');
});

test.each([
  ['w', 0],
  ['u', 0],
  ['d', 3],
])('Ctrl+%s with nothing to delete tells the page nothing', (key, at) => {
  expect(press(new FakeField('one', at), key)).toMatchObject({ taken: true, told: [] });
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
  const kept = { text: 'one two| three', taken: false, told: [] };

  expect(press(new FakeField('one two three', 7), key, held)).toEqual(kept);
});

test('leaves a field without a text cursor alone, such as a checkbox', () => {
  expect(press(new FakeField('on', null), 'w')).toEqual({ text: '|on', taken: false, told: [] });
});
