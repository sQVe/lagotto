import { expect, test } from 'vitest';

import { changedWords } from './changedWords.ts';
import type { ChangedPart } from './changedWords.ts';

const read = (lines: readonly string[], parts: readonly ChangedPart[]) =>
  parts.map(({ line, start, end }) => [line, lines[line]?.slice(start, end)]);

const compare = (old: readonly string[], next: readonly string[]) => {
  const { left, right } = changedWords(old, next);

  return { left: read(old, left), right: read(next, right) };
};

test('marks only the part of a line that changed', () => {
  expect(compare(['same', 'return small;'], ['same', 'return large;'])).toEqual({
    left: [[1, 'small']],
    right: [[1, 'large']],
  });
});

test('marks all text of a new line, and nothing in an empty one', () => {
  expect(compare(['first', 'last'], ['first', 'new', '', 'newer', 'last'])).toEqual({
    left: [],
    right: [
      [1, 'new'],
      [3, 'newer'],
    ],
  });
});

test('marks one stretch in a line when a larger change ends just above it', () => {
  const old = [
    '  while (count < room && pattern.test(content)) {',
    '    count++;',
    '  }',
    '',
    '  return { count, excerpt: excerptOf(content, first.index, first[0].length) };',
  ];

  const next = [
    '  while (starts.length < room) {',
    '    const next = pattern.exec(content);',
    '',
    '    if (!next) {',
    '      break;',
    '    }',
    '',
    '    starts.push(next.index);',
    '  }',
    '',
    '  const excerpt = excerptOf(content, first.index, first[0].length);',
    '',
    '  return { count: starts.length, starts, excerpt };',
  ];

  const { left, right } = compare(old, next);

  expect(left.filter(([line]) => line === 4)).toEqual([[4, '  return { count, excerpt:']]);

  expect(right.filter(([line]) => line === 10)).toEqual([
    [10, '  const excerpt ='],
    [10, ';'],
  ]);
});

test('marks only the characters that differ in words that are mostly the same', () => {
  expect(compare(['size > 400'], ['size > 600'])).toEqual({ left: [[0, '4']], right: [[0, '6']] });
});

test('finds nothing in lines that are the same', () => {
  expect(compare(['one', 'two'], ['one', 'two'])).toEqual({ left: [], right: [] });
});

test('marks all text when a page has lines of one version only', () => {
  expect(compare([], ['new', '  newer'])).toEqual({
    left: [],
    right: [
      [0, 'new'],
      [1, '  newer'],
    ],
  });

  expect(compare(['old'], [])).toEqual({ left: [[0, 'old']], right: [] });
});

test('leaves out a very long line, and still marks the lines around it', () => {
  const long = 'word '.repeat(2000);

  expect(compare([long, 'size > 4'], [`${long}more`, 'size > 6'])).toEqual({
    left: [[1, '4']],
    right: [[1, '6']],
  });
});
