import { expect, test } from 'vitest';

import { defaultChoices } from '../core/choices/choices.ts';
import { clearable, narrow, searchedIn } from './narrowing.ts';

const files = [
  { path: 'src/main.ts', group: 'Code' },
  { path: 'guide.md', group: 'Docs' },
];

const model = {
  review: { files },
  choices: defaultChoices,
  passed: [],
  sorted: [0, 1],
  query: '',
  mode: 'name' as const,
  kinds: ['Docs'],
  only: '',
  viewed: [],
  selection: [],
  queue: [],
  cleared: [],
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
});

test('a text search looks only in the selected files, and does not count hidden ones', () => {
  const place = { order: [0, 1, 2], hidden: [2] };

  expect(searchedIn({ ...place, selection: [] })).toEqual({ files: [0, 1], hidden: [2] });
  expect(searchedIn({ ...place, selection: [1, 2] })).toEqual({ files: [1], hidden: [] });
});

test('a selected file stays in the diff when it is viewed, and is done in the list', () => {
  expect(narrow(everything, { selection: [0, 1], viewed: [1] })).toMatchObject({
    listed: [0, 1],
    sections: [{}, { files: [0] }, { files: [1] }],
  });

  expect(narrow(everything, { selection: [1], viewed: [1] })).toMatchObject({ listed: [1] });
});

test('a viewed file is done and leaves the diff, until the reader goes to it or searches', () => {
  const viewed = { ...model, kinds: [], viewed: [0] };
  const [left, done] = [{ name: 'Files' }, { name: 'Done' }];
  const review = { name: 'Review', files: [] };

  expect(narrow(viewed)).toMatchObject({
    order: [1, 0],
    sections: [review, { ...left, files: [1] }, { ...done, files: [0], folded: true }],
    listed: [1],
    hidden: [],
  });

  expect(narrow(viewed, { pinned: 0 })).toMatchObject({ listed: [1, 0], outside: undefined });

  expect(narrow(viewed, { query: 'main' })).toMatchObject({
    sections: [review, { ...left, files: [] }, { ...done, files: [0], folded: false }],
    listed: [0],
  });
});

test('files in Review come first in their own order, as far as a filter shows them', () => {
  const queue = [1, 0].map((index) => ({ index, off: false }));
  const sorted = { ...everything, sorted: [0, 1], queue };

  expect(narrow(sorted)).toMatchObject({
    order: [1, 0],
    sections: [{ files: [1, 0] }, { files: [] }, { files: [] }],
    listed: [1, 0],
  });

  expect(narrow(sorted, { viewed: [1] })).toMatchObject({
    sections: [{ files: [0] }, { files: [] }, { files: [1] }],
    listed: [0],
  });

  expect(narrow(sorted, { kinds: ['Docs'] })).toMatchObject({
    sections: [{ files: [1] }, { files: [] }, { files: [] }],
    hidden: [0],
  });

  expect(narrow(sorted, { query: 'main' })).toMatchObject({
    sections: [{ files: [0] }, { files: [] }, { files: [] }],
    listed: [0],
  });
});

test('a viewed file that the filter leaves out is not among the done ones', () => {
  expect(narrow(model, { viewed: [0] })).toMatchObject({
    sections: [{ files: [] }, { files: [1] }, { files: [] }],
    hidden: [0],
  });
});

test('a cleared file is done after the viewed ones, until it changes', () => {
  const both = { ...model, kinds: [], viewed: [1], cleared: [{ index: 0, changed: false }] };

  expect(narrow(both)).toMatchObject({
    order: [1, 0],
    sections: [{ files: [] }, { files: [] }, { files: [1, 0], note: '1 viewed, 1 not read' }],
    listed: [],
  });

  expect(narrow({ ...both, cleared: [{ index: 0, changed: true }] })).toMatchObject({
    sections: [{ files: [] }, { files: [0] }, { files: [1] }],
    listed: [0],
  });
});

test('a filter keeps files from being cleared, also the picked one that still shows', () => {
  const picked = narrow(model, { pinned: 0 });

  expect(clearable({ ...picked, parts: [] })).toEqual([1]);
  expect(clearable({ ...picked, parts: [{ index: 1 }] })).toEqual([]);
});

test('selected files are not cleared with the rest', () => {
  const selected = narrow(everything, { selection: [0] });

  expect(clearable({ ...selected, parts: [] })).toEqual([1]);
  expect(clearable({ ...selected, selection: [0, 1], parts: [] })).toEqual([]);
});

test('nothing can be cleared while a text search has no answer to what is typed', () => {
  const searching = narrow({ ...model, kinds: [], mode: 'text' as const, query: 'main' });
  const found = { query: 'mai', lines: [], hidden: 0, more: false };

  expect(clearable({ ...searching, parts: [] })).toEqual([]);
  expect(clearable({ ...searching, found, parts: [] })).toEqual([]);
});
