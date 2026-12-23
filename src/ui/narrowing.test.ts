import { expect, test } from 'vitest';

import { defaultChoices } from '../core/choices/choices.ts';
import { narrow } from './narrowing.ts';

const files = [
  { path: 'src/main.ts', group: 'Code' },
  { path: 'guide.md', group: 'Docs' },
];

const model = {
  review: { files },
  choices: defaultChoices,
  passed: [],
  order: [0, 1],
  query: '',
  mode: 'name' as const,
  kinds: ['Docs'],
  only: '',
  hideViewed: false,
  viewed: [],
  pinned: undefined,
  found: undefined,
};

test('knows a picked file that the filter leaves out, until the filter takes it in', () => {
  const picked = narrow(model, { pinned: 0 });

  expect(picked).toMatchObject({ listed: [0, 1], outside: 0 });
  expect(narrow(picked, { kinds: [] })).toMatchObject({ listed: [0, 1], outside: undefined });
  expect(narrow(model, { pinned: 1 })).toMatchObject({ listed: [1], outside: undefined });
});
