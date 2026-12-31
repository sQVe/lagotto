import { expect, test } from 'vitest';

import { descriptionIn } from './description.ts';

test.for<[string, string[], string | undefined]>([
  ['a line', ['// Reads names.'], 'Reads names.'],
  ['lines that go on', ['// Reads the', '// names. Skips others.'], 'Reads the names.'],
  ['a line without an end', ['// reads names'], 'reads names'],
  ['a block', ['/* Reads names. */'], 'Reads names.'],
  [
    'JSDoc',
    ['/**\n   * Reads names\n   * at once.\n   *\n   * Slowly.\n   */'],
    'Reads names at once.',
  ],
  ['a title without a stop', ['/**\n * Reads names\n *\n * Slowly.\n */'], 'Reads names'],
  ['tags after the text', ['/**\n * Reads names.\n * @param a one\n */'], 'Reads names.'],
  ['tags alone', ['/** @internal */'], undefined],
  ['a link', ['/** Reads {@link Names} and {@link Other|others}. */'], 'Reads Names and others.'],
  ['a dot inside a word', ['// Reads package.json first. Then more.'], 'Reads package.json first.'],
  [
    'a short form',
    ['// Reads tools, e.g. Git, first. Then more.'],
    'Reads tools, e.g. Git, first.',
  ],
  ['a list after the text', ['/**\n * Reads:\n * - names\n */'], 'Reads:'],
  ['a line that only divides', ['// --------', '// Reads names.', '// --------'], 'Reads names.'],
  ['the last of two blocks', ['/** The section. */', '/** Reads names. */'], 'Reads names.'],
  ['a line after a block', ['/* The section. */', '// Reads names.'], 'Reads names.'],
  ['a tool line below', ['// Reads names.', '// eslint-disable-next-line a'], 'Reads names.'],
  ['a tool line above', ['// @ts-expect-error Wrong type', '// Reads names.'], 'Reads names.'],
  ['nothing', [], undefined],
])('finds the first sentence in %s', ([, comments, sentence]) => {
  expect(descriptionIn(comments)?.sentence).toBe(sentence);
});

test.for([
  '// eslint-disable-next-line max-lines -- It is a table.',
  '/* eslint-disable */',
  '/* eslint no-console: 0 */',
  '/* global window, document: writable */',
  '// oxlint-disable-next-line no-console',
  '// biome-ignore lint: needed',
  '// prettier-ignore',
  '// @ts-ignore',
  '// @ts-expect-error The types are wrong.',
  '/* istanbul ignore next */',
  '/* v8 ignore start */',
  '// #region Reading',
  '/// <reference types="node" />',
  '/* @__PURE__ */',
  '// @vitest-environment node',
  '// deno-lint-ignore no-explicit-any',
  '// stylelint-disable-line',
  '// cspell:disable-next-line',
  '/* node:coverage disable */',
])('says nothing for %s', (comment) => {
  expect(descriptionIn([comment])).toBeUndefined();
});

test.for(['eslint reads this list.', 'global names, read once.', 'prettier-like output.'])(
  'a comment about a tool is not one for it: %s',
  (words) => {
    expect(descriptionIn(['// ' + words])?.sentence).toBe(words);
  },
);

test('keeps the paragraphs and lists of the whole comment', () => {
  const comment =
    '/**\n   * Reads names\n   * at once.\n   *\n   * Slowly:\n   *   - one\n   *     by one\n   * @param a one\n   */';

  expect(descriptionIn([comment])?.comment).toBe(
    'Reads names at once.\n\nSlowly:\n- one by one\n@param a one',
  );
});
