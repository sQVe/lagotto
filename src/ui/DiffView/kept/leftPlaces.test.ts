import { expect, test } from 'vitest';

import { nothingKept } from './kept.ts';
import { leavePlace, leftPlace } from './leftPlaces.ts';

test('a file beside the diff keeps its place until another version is left', () => {
  leavePlace({ version: 0, path: 'a.ts' }, { ...nothingKept, picked: 1 });
  leavePlace({ version: 0, path: 'b.ts' }, { ...nothingKept, picked: 2 });

  expect(leftPlace({ version: 0, path: 'a.ts' })).toMatchObject({ picked: 1 });
  expect(leftPlace({ version: 0, path: 'b.ts' })).toMatchObject({ picked: 2 });
  expect(leftPlace({ version: 1, path: 'a.ts' })).toBeUndefined();

  leavePlace({ version: 1, path: 'b.ts' }, { ...nothingKept, picked: 3 });
  expect(leftPlace({ version: 0, path: 'a.ts' })).toBeUndefined();
  expect(leftPlace({ version: 1, path: 'a.ts' })).toBeUndefined();
  expect(leftPlace({ version: 1, path: 'b.ts' })).toMatchObject({ picked: 3 });
});
