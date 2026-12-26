import { expect, test } from 'vitest';

import { hasTooManyParts } from './svgParts.ts';

const repeat = (use: string, times: number) => Array.from({ length: times }, () => use).join('');

/** Says 100,000 squares, written with the given `use`, which has the name of a group in place of ID. */
const squares = (use: string) => {
  const groups = Array.from(
    { length: 5 },
    (_, level) => `<g id="l${level + 1}">` + repeat(use.replace('ID', 'l' + level), 10) + '</g>',
  );

  return '<svg><rect id="l0"/>' + groups.join('\n') + '</svg>';
};

const symbols = (uses: number) =>
  '<svg><symbol id="a"><g><path d="M1 1"/><path d="M2 2"/></g></symbol>' +
  repeat('<use href="#a"/>', uses) +
  '</svg>';

test('counts each repeat of a part', () => {
  // Five parts for each use, after five for the rest.
  expect(hasTooManyParts(symbols(5999))).toBe(false);
  expect(hasTooManyParts(symbols(6000))).toBe(true);
});

test.for([
  ['a long tag', '<use xlink:href="#ID" x="2">\n</use>'],
  ['single quotes', "<use x='>' href = '#ID' />"],
  ['a prefix', '<svg:use\n  xlink:href="#ID"/>'],
  ['a comment', '<!-- </g><g id="a"> --><use href="#ID"/>'],
  ['a style', '<style><![CDATA[ g > a { } </g> ]]></style><use href="#ID"/>'],
] as const)('finds what is repeated beside %s', ([, use]) => {
  expect(hasTooManyParts(squares(use))).toBe(true);
});

test('reads past what stands before the image', () => {
  const start =
    '<?xml version="1.0"?>\n<!-- Drawn by hand -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "a.dtd" [\n' +
    '  <!ENTITY name "http://www.w3.org/2000/svg">\n]>\n';

  expect(hasTooManyParts(start + squares('<use href="#ID"/>'))).toBe(true);
});

test('keeps an image that repeats itself, uses a missing part or only links', () => {
  const self =
    '<g id="a"><rect/><use href="#a"/><use href="#b"/></g><g id="b"><use href="#a"/></g>';

  expect(hasTooManyParts('<svg>' + self + repeat('<use href="#gone"/>', 1000) + '</svg>')).toBe(
    false,
  );

  expect(hasTooManyParts(squares('<a href="#ID"/>'))).toBe(false);
});

test.for(['<a ', '<a "', '<!--', '<![CDATA[', '<!DOCTYPE [', '<?', 'a'])(
  'reads a broken file full of %s in one pass',
  (text) => {
    expect(hasTooManyParts('<' + text.repeat(100_000))).toBe(false);
  },
);
