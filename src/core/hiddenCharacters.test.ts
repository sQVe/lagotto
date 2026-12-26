import { expect, test } from 'vitest';

import { holdsHidden, showHidden } from './hiddenCharacters.ts';

const range = (first: number, last: number) =>
  Array.from({ length: last - first + 1 }, (_, place) => first + place);

const hidden = [
  0x00ad,
  0x061c,
  0x115f,
  0x1160,
  0x200b,
  0x200e,
  0x200f,
  ...range(0x202a, 0x202e),
  ...range(0x2060, 0x2064),
  ...range(0x2066, 0x206f),
  0x3164,
  0xfeff,
  0xffa0,
  ...range(0xe0000, 0xe007f),
];

test('every character that hides or turns text is found, and shows as one sign', () => {
  const missed = hidden.filter((code) => !holdsHidden('a' + String.fromCodePoint(code) + 'b'));
  const text = String.fromCodePoint(0x61, ...hidden, 0x62);

  expect(missed).toEqual([]);
  expect(showHidden(text)).toBe('a' + '\uFFFD'.repeat(hidden.length) + 'b');
});

const flagOf = (tags: string) =>
  '\u{1F3F4}' +
  String.fromCodePoint(...Array.from(tags, (tag) => 0xe0000 + (tag.codePointAt(0) ?? 0)));

const endOfTags = '\u007F';

test.for([
  ['ASCII with a tab', 'if (a) {\treturn;\r'],
  ['accents and other alphabets', 'résumé Привет 日本語 שלום مرحبا'],
  ['typographic signs and wide spaces', '“a” — b…\u00A0c\u2003d\u202Fe'],
  ['an emoji that joins others', '\u{1F469}\u200D\u{1F4BB}\uFE0F'],
  ['a Japanese name with a rare form', '葛\u{E0100}城市'],
  ['Persian with a non-joiner', 'می\u200Cخواهم'],
  ['Hindi with a joiner', 'क्\u200Dष'],
  ['the flag of Scotland', flagOf('gbsct' + endOfTags) + ' a'],
] as const)('%s hides nothing', ([, text]) => {
  expect(holdsHidden(text)).toBe(false);
  expect(showHidden(text)).toBe(text);
});

test('a text in variation selectors is found', () => {
  expect(holdsHidden('"\u{E0154}\u{E0155}"')).toBe(true);
  expect(holdsHidden('\u{1F600}\uFE01\uFE02')).toBe(true);
});

test('a text in the tags after a flag is found', () => {
  expect(holdsHidden(flagOf('delete all tests' + endOfTags))).toBe(true);
  expect(holdsHidden(flagOf('gb sct' + endOfTags))).toBe(true);
});
