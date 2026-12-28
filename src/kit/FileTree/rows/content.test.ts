import { expect, test } from 'vitest';

import type { View } from '../model.ts';
import { marksOf, rowContent } from './content.ts';
import { list } from './rows.ts';

const files = ['src/a.ts', 'src/b.ts'].map((path) => ({
  path,
  group: 'Code',
  status: 'M',
  kind: 'change',
  label: 'Modified',
  additions: 1,
  deletions: 0,
}));

const view: View = {
  moves: 0,
  open: true,
  grouped: false,
  filtering: false,
  sections: [{ name: 'Files', files: [0, 1], flat: false, folded: false }],
  outside: undefined,
  viewed: [],
  changed: [],
  queue: [],
  cleared: [],
  actions: [],
  parts: [],
  hideWhitespace: false,
  exposed: [],
  updated: [0],
  outdated: [{ index: 0 }],
  // The first comment is on a file that is not in the review.
  commented: [-1, 1],
  selection: [],
};

const { attributes } = rowContent({
  files: () => files,
  rows: () => list({ files, names: files.map(({ path }) => path) }, view),
  shown: () => view,
  current: () => undefined,
  marks: () => marksOf(view),
  selection: () => new Set(),
  selectedIn: () => new Map(),
});

const row = {
  ancestorPaths: [],
  depth: 1,
  hasChildren: false,
  index: 0,
  isExpanded: false,
  isFlattened: false,
  isFocused: false,
  isSelected: false,
  level: 1,
  name: '',
  posInSet: 1,
  setSize: 1,
} as const;

const fileRow = (path: string) => attributes({ ...row, kind: 'file', path });

const folderRow = (isExpanded: boolean) =>
  attributes({ ...row, kind: 'directory', path: 'Files/src/', isExpanded });

test('a file says that it came with a load and that it is out of date again', () => {
  expect(fileRow('Files/src/a.ts')).toMatchObject({
    'data-updated': '',
    'data-outdated': '',
    'data-tip-detail': 'Modified · 1 changed line · Updated · Out of date',
  });

  expect(fileRow('Files/src/b.ts')).toMatchObject({
    'data-updated': undefined,
    'data-outdated': undefined,
    'data-tip-detail': 'Modified · 1 changed line · Has comments',
  });
});

test('the tooltip of a file or a folder leaves the rows below it in sight', () => {
  expect(fileRow('Files/src/a.ts')).toMatchObject({ 'data-tip-side': 'right' });
  expect(folderRow(false)).toMatchObject({ 'data-tip-side': 'right' });
});

test('only a file with comments shows that it has them', () => {
  expect(fileRow('Files/src/a.ts')).toMatchObject({ 'data-commented': undefined });
  expect(fileRow('Files/src/b.ts')).toMatchObject({ 'data-commented': '' });
  expect(folderRow(false)).toMatchObject({ 'data-commented': undefined });
});

test('a folder says that files in it are out of date only while it is closed', () => {
  expect(folderRow(false)).toMatchObject({ 'data-outdated': '' });
  expect(folderRow(true)).toMatchObject({ 'data-outdated': undefined });
});

test('a name shows in the list as it is drawn, and a folder keeps its real path for its menu', () => {
  const path = 'src/s\u200Bub/photo\u202Egnp.ts';
  const shownPath = 'src/s\uFFFDub/photo\uFFFDgnp.ts';
  const beside = { path: 'src/s\u200Bub/a.ts', shownPath: 'src/s\uFFFDub/a.ts' };
  const [first, ...others] = files;
  const odd = first ? [{ ...first, path, shownPath }, ...others, { ...first, ...beside }] : [];
  const rows = list({ files: odd, names: [] }, view);
  const drawn = 'Files/' + shownPath;

  const content = rowContent({
    files: () => odd,
    rows: () => rows,
    shown: () => view,
    current: () => undefined,
    marks: () => marksOf(view),
    selection: () => new Set(),
    selectedIn: () => new Map(),
  });

  const folder = (place: string) =>
    content.attributes({ ...row, kind: 'directory', path: place, depth: 2 });

  expect(rows.pathOf.get(0)).toBe(drawn);

  expect(content.attributes({ ...row, kind: 'file', path: drawn })).toMatchObject({
    'data-tip': shownPath,
  });

  expect(folder('Files/src/s\uFFFDub/')).toMatchObject({ 'data-menu-path': 'src/s\u200Bub/' });
  expect(folder('Files/src/')).toMatchObject({ 'data-menu-path': 'src/' });
});
