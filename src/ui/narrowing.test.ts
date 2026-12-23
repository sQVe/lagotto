import { expect, test } from 'vitest';

import { defaultChoices } from '../core/choices/choices.ts';
import { narrow, searchedIn } from './narrowing.ts';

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
  selection: [],
  pinned: undefined,
  found: undefined,
};

test('knows a picked file that the filter leaves out, until the filter takes it in', () => {
  const picked = narrow(model, { pinned: 0 });

  expect(picked).toMatchObject({ listed: [0, 1], outside: 0 });
  expect(narrow(picked, { kinds: [] })).toMatchObject({ listed: [0, 1], outside: undefined });
  expect(narrow(model, { pinned: 1 })).toMatchObject({ listed: [1], outside: undefined });
});

const everything = { ...model, kinds: [] };

test('a selection limits the diff, and a name search only the list', () => {
  const selected = narrow(everything, { selection: [0] });

  expect(selected).toMatchObject({ listed: [0], rows: [0, 1] });
  expect(narrow(selected, { query: 'guide' })).toMatchObject({ listed: [0], rows: [1] });
});

test('a selected file that a filter hides leaves the diff but stays selected', () => {
  const selected = narrow(everything, { selection: [0, 1] });

  expect(narrow(selected, { kinds: ['Docs'] })).toMatchObject({ listed: [1], selection: [0, 1] });

  expect(narrow(selected, { hideViewed: true, viewed: [1] })).toMatchObject({
    listed: [0],
    selection: [0, 1],
  });
});

test('a text search looks only in the selected files, and does not count hidden ones', () => {
  const place = { order: [0, 1, 2], hidden: [2] };

  expect(searchedIn({ ...place, selection: [] })).toEqual({ files: [0, 1], hidden: [2] });
  expect(searchedIn({ ...place, selection: [1, 2] })).toEqual({ files: [1], hidden: [] });
});
