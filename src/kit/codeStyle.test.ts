import { expect, test } from 'vitest';

import { codeStyle, isInstalled, lineHeight } from './codeStyle.ts';

const usual = { font: '', textSize: 13, tabWidth: 4 };

test.for([
  [10, 15],
  [13, 20],
  [24, 37],
] as const)('a text size of %i has whole lines of %i pixels', ([textSize, height]) => {
  expect(lineHeight(textSize)).toBe(height);
});

test.for([
  ['', 'var(--font-mono)'],
  ['  ', 'var(--font-mono)'],
  [' Fira Code ', '"Fira Code", var(--font-mono)'],
  ['My "best" font', String.raw`"My \"best\" font", var(--font-mono)`],
  ['a\\', String.raw`"a\\", var(--font-mono)`],
  ['a\n; color: red', '"a ; color: red", var(--font-mono)'],
] as const)('asks for the font %j as %s', ([font, family]) => {
  expect(codeStyle({ ...usual, font })['--font-source']).toBe(family);
});

test.for(['', '  ', 'ibm plex mono'])(
  'the font %j that comes with Lagotto is never missing',
  (font) => {
    expect(isInstalled(font)).toBe(true);
  },
);
