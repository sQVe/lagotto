import { expect, test } from 'vitest';

import { listBases } from './basePicker.ts';

const bases = {
  parent: { name: 'feat/parent', files: 3 },
  default: { name: 'origin/main', files: 12 },
  others: ['feat/newest', 'fix/older'],
};

const pick = (name: string | null) => name;

const rowsOf = (base: string, query = '', from: Parameters<typeof listBases>[0]['bases'] = bases) =>
  listBases({ bases: from, base }, query, pick).flatMap(({ name: group, commands }) =>
    commands.map(({ label, detail, current, message }) => [group, label, detail, current, message]),
  );

const parent = ['This branch is built on', 'feat/parent', '3 files'];
const usual = ['Default branch', 'origin/main', '12 files'];

const others = [
  ['Other branches', 'feat/newest', undefined, false, 'feat/newest'],
  ['Other branches', 'fix/older', undefined, false, 'fix/older'],
];

test('puts the branch first that is not chosen, of the parent and the default one', () => {
  expect(rowsOf('origin/main')).toEqual([
    [...parent, false, 'feat/parent'],
    [...usual, true, null],
    ...others,
  ]);

  expect(rowsOf('feat/parent')).toEqual([
    [...usual, false, null],
    [...parent, true, 'feat/parent'],
    ...others,
  ]);
});

test('starts with the default branch when nothing says what this one is built on', () => {
  const { parent: _, ...unknown } = bases;

  expect(rowsOf('origin/main', '', unknown)[0]).toEqual([...usual, true, null]);
});

test('typing finds any branch', () => {
  expect(rowsOf('origin/main', 'old')).toEqual([
    ['Branches', 'fix/older', undefined, false, 'fix/older'],
  ]);

  expect(rowsOf('origin/main', 'paren')).toEqual([
    ['Branches', 'feat/parent', '3 files', false, 'feat/parent'],
  ]);

  expect(rowsOf('origin/main', 'zzz')).toEqual([]);
});

test('says when it only guesses which branch this one is built on', () => {
  const [first] = rowsOf('origin/main', '', { ...bases, isGuess: true });

  expect(first).toEqual([
    'Shares commits with this branch',
    ...parent.slice(1),
    false,
    'feat/parent',
  ]);
});
