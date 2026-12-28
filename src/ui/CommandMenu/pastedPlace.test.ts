import { expect, test } from 'vitest';

import { readPlace } from './pastedPlace.ts';

const path = 'src/a.ts';

test.for([
  ['src/a.ts', { path }],
  ['src/a.ts:42', { path, lines: [42, 42] }],
  ['src/a.ts:17-23', { path, lines: [17, 23] }],
  ['`src/a.ts:17-23`', { path, lines: [17, 23] }],
  ['  src/a.ts:42\n', { path, lines: [42, 42] }],
  // A compiler writes the character after the line.
  ['src/a.ts:42:7', { path, lines: [42, 42] }],
  ['src/a.ts:42:7:', { path, lines: [42, 42] }],
  // The forms that Y writes for characters, a file and lines of the old version.
  ['`src/a.ts:10:3-6`', { path, lines: [10, 10] }],
  ['`src/a.ts:10:8-11.4`', { path, lines: [10, 11] }],
  ['`src/a.ts` (old 1-3, deleted)', { path, lines: [1, 3] }],
  ['`src/a.ts` (old 3:2-4, deleted)', { path, lines: [3, 3] }],
  // An old line of a file that is still there has another number now.
  ['`src/a.ts` (old 3)', { path }],
  ['`src/a.ts` (old 3, renamed from `deleted.ts`)', { path }],
  ['`src/a.ts` (old 1-3, 7, deleted)', { path, lines: [1, 3] }],
  // The field joins the lines of what Y copied.
  ['`src/a.ts:17-23````ts const a = 1;', { path, lines: [17, 23] }],
  ['`` src/`a`.ts:4 ``', { path: 'src/`a`.ts', lines: [4, 4] }],
  ['``src/`a.ts:4`````ts const a = 1;', { path: 'src/`a.ts', lines: [4, 4] }],
  ['src/a.ts:' + '9'.repeat(320), { path, lines: [2_147_483_647, 2_147_483_647] }],
  // Before the number is there, the file stays in the list.
  ['src/a.ts:', { path }],
  ['src/a.ts:17-', { path, lines: [17, 17] }],
  ['src/a.ts:0', { path }],
  ['src/a.ts:23-17', { path, lines: [23, 23] }],
] as const)('reads %s', ([query, place]) => {
  expect(readPlace(query)).toEqual(place);
});
