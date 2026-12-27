import { expect, it } from 'vitest';

import { addLoad, copiedBefore, noLoads, noteCopy, startOf } from './loads.ts';
import type { Loads } from './loads.ts';

const load = (saved: Loads, id: string, print = id) =>
  addLoad(saved, { id, opened: Number(id), base: 'base', head: 'head', print });

const copy = (saved: Loads, on: string, print: string) => noteCopy(saved, { load: on, print });

it('starts from the load before until comments are copied', () => {
  const first = load(noLoads, '1');
  const third = load(load(first, '2'), '3');

  expect(startOf(first, '1')).toBeUndefined();
  expect(startOf(third, '3')?.id).toBe('2');
  expect(copiedBefore(third, '3')).toBeUndefined();
});

it('starts from the load on screen at the last copy of other comments', () => {
  const copied = copy(load(noLoads, '1420'), '1420', 'a');
  const halfway = load(copied, '1430');
  const done = load(halfway, '1441');
  const again = copy(done, '1441', 'b');
  const next = load(again, '1450');

  expect(startOf(halfway, '1430')?.id).toBe('1420');
  expect(startOf(done, '1441')?.id).toBe('1420');
  // Copying changes nothing about what is on screen.
  expect(startOf(again, '1441')?.id).toBe('1420');
  expect(startOf(next, '1450')?.id).toBe('1441');
  expect(copiedBefore(next, '1450')?.id).toBe('1441');
});

it('stays where it is when the same comments are copied again', () => {
  const copied = copy(load(noLoads, '1'), '1', 'a');
  const again = copy(load(copied, '2'), '2', 'a');

  expect(startOf(load(again, '3'), '3')?.id).toBe('1');
});

it('counts a load with the same changes as the one before it', () => {
  const second = load(load(noLoads, '1'), '2');

  expect(load(second, '3', '2')).toEqual(second);
});

it('goes back to an older version of the changes as a load of its own', () => {
  const back = load(load(copy(load(noLoads, '1', 'x'), '1', 'a'), '2'), '3', 'x');

  expect(startOf(back, '3')?.id).toBe('1');
});

it('keeps the last five loads, and the start', () => {
  const ids = ['1', '2', '3', '4', '5', '6', '7', '8'];
  const plain = ids.reduce((saved, id) => load(saved, id), noLoads);

  const copied = ids
    .slice(1)
    .reduce((saved, id) => load(saved, id), copy(load(noLoads, '1'), '1', 'a'));

  expect(plain.loads.map(({ id }) => id)).toEqual(['4', '5', '6', '7', '8']);
  expect(copied.loads.map(({ id }) => id)).toEqual(['1', '4', '5', '6', '7', '8']);
  expect(startOf(copied, '8')?.id).toBe('1');
});

it('notes a copy in a window that has an older load on screen', () => {
  const second = load(load(noLoads, '1'), '2');
  const copied = copy(second, '1', 'a');

  expect(startOf(load(copied, '3'), '3')?.id).toBe('1');
  expect(copy(second, 'gone', 'a')).toBe(second);
});

it('puts a load that another window saved later where it belongs', () => {
  const late = load(load(load(noLoads, '1'), '3'), '2');

  expect(late.loads.map(({ id }) => id)).toEqual(['1', '2', '3']);
  expect(startOf(late, '3')?.id).toBe('2');
  expect(startOf(late, '2')?.id).toBe('1');
  expect(load(load(load(noLoads, '1'), '3'), '2', '3').loads).toHaveLength(2);
});
