import { expect, test } from 'vitest';

import type { View } from '../model.ts';
import { list } from './rows.ts';

const fileAt = (path: string) => ({
  path,
  group: path.endsWith('.md') ? 'Docs' : 'Code',
  status: 'M',
  kind: 'change',
  label: 'Modified',
  additions: 1,
  deletions: 0,
});

const viewOf = (files: readonly number[], change: Partial<View> = {}): View => ({
  moves: 0,
  open: true,
  grouped: false,
  filtering: false,
  sections: [{ name: 'Files', files, flat: false, folded: false }],
  outside: undefined,
  viewed: [],
  changed: [],
  queue: [],
  cleared: [],
  actions: [],
  parts: [],
  hideWhitespace: false,
  exposed: [],
  updated: [],
  outdated: [],
  commented: [],
  selection: [],
  ...change,
});

/** The rows as they look, without the marks that keep them apart. */
const draw = (paths: readonly string[], change: Partial<View> = {}, listed = paths.keys()) => {
  const files = paths.map(fileAt);
  const rows = list({ files, names: paths }, viewOf(Array.from(listed), change));

  return Array.from(rows.indices.keys(), (row) => {
    const beside = rows.beside.get(row);

    return row.replaceAll(/[\u2060\u2061]/gu, '') + (beside === undefined ? '' : ' < ' + beside);
  });
};

test('a file that is alone in its folder takes the place of the folder', () => {
  expect(draw(['.changeset/one.md', 'docs/adr/two.md', 'src/app/main.ts', 'three.toml'])).toEqual([
    'Files/one.md < .changeset',
    'Files/two.md < docs/adr',
    'Files/main.ts < src/app',
    'Files/three.toml',
  ]);
});

test('a folder with several files stays, and a lone file in it says the folders from there', () => {
  expect(draw(['src/core/a.ts', 'src/core/b.ts', 'src/kit/overlays/c.ts', 'src/d.ts'])).toEqual([
    'Files/src/core/a.ts',
    'Files/src/core/b.ts',
    'Files/src/c.ts < kit/overlays',
    'Files/src/d.ts',
  ]);
});

test('a folder keeps its row when the list leaves out all but one of its files', () => {
  expect(draw(['src/a.ts', 'src/b.ts', 'docs/c.md'], {}, [1, 2].values())).toEqual([
    'Files/src/b.ts',
    'Files/c.md < docs',
  ]);
});

test('grouped by kind, a file is alone when no other of its kind is in the folder', () => {
  expect(draw(['src/a.ts', 'src/b.md'])).toEqual(['Files/src/a.ts', 'Files/src/b.md']);

  expect(draw(['src/a.ts', 'src/b.md'], { grouped: true })).toEqual([
    'Files/Code/a.ts < src',
    'Files/Docs/b.md < src',
  ]);
});

test('lone files that share a name each have a row with that name and their own folder', () => {
  const paths = ['a/index.ts', 'b/index.ts', 'c/index.ts', 'index.ts'];

  expect(draw(paths)).toEqual([
    'Files/index.ts < a',
    'Files/index.ts < b',
    'Files/index.ts < c',
    'Files/index.ts',
  ]);

  const files = paths.map(fileAt);
  const { indices, pathOf } = list({ files, names: paths }, viewOf([0, 1, 2, 3]));

  expect(Array.from(indices.values())).toEqual([0, 1, 2, 3]);
  expect(pathOf.get(3)).toBe('Files/index.ts');
});

test('a lone file keeps its row while others with its name leave the list', () => {
  const files = ['a/index.ts', 'b/index.ts', 'c/index.ts'].map(fileAt);
  const rowOf = (listed: number[]) => list({ files, names: [] }, viewOf(listed)).pathOf.get(1);

  expect(rowOf([1])).toBe(rowOf([0, 1, 2]));
});

test('a new folder that is a separate checkout shows its name', () => {
  expect(draw(['sub/', 'tools/kit/'])).toEqual(['Files/sub', 'Files/kit < tools']);
});

test('a list of names shows no folders beside them', () => {
  const sections = [{ name: 'Done', files: [0], flat: true, folded: false }];
  const rows = list({ files: [fileAt('src/a.ts')], names: ['a.ts'] }, viewOf([], { sections }));

  expect(rows.beside.size).toBe(0);
  expect(rows.pathOf.get(0)).toBe('Done/a.ts');
});
