import { expect, it } from 'vitest';

import type { ListedBranch } from '../core/review.ts';
import { ageOf, listGroups } from './switcher.ts';

const now = 1_000_000_000_000;
const minute = 60_000;

const branch = (name: string, minutes: number, own: Partial<ListedBranch> = {}): ListedBranch => ({
  folder: '/work/' + name.replaceAll('/', '-'),
  name,
  isDetached: false,
  commit: name,
  isAhead: true,
  isEdited: false,
  remote: 'there',
  changed: now - minutes * minute,
  made: 0,
  ...own,
});

const branches = [
  branch('feat/one', 1),
  branch('feat/two', 2),
  branch('fix/three', 3),
  branch('docs/four', 4),
  branch('feat/five', 5),
  branch('feat/six', 6),
  branch('feat/seven', 7),
  branch('main', 8, { isAhead: false }),
  branch('feat/merged', 9, { remote: 'deleted' }),
  branch('chore/tidy', 10, { folder: '/work/review-forty', isAhead: false }),
];

const list = (query: string, visited: readonly string[] = [], folder = '/work/feat-two') =>
  listGroups({ branches, now }, { folder, visited, project: 'Lagotto' }, query, (picked) => picked);

const namesIn = (groups: ReturnType<typeof list>) =>
  Object.fromEntries(groups.map(({ name, commands }) => [name, commands.map((row) => row.name)]));

it('starts with the last three, and then five of the project', () => {
  const visited = [
    '/work/main',
    '/work/gone',
    '/work/feat-seven',
    '/work/feat-one',
    '/work/feat-six',
  ];

  expect(namesIn(list('', visited))).toEqual({
    Recent: ['main', 'feat/seven', 'feat/one'],
    Lagotto: ['feat/two', 'feat/six', 'fix/three', 'docs/four', 'feat/five'],
  });
});

it('marks the one on screen', () => {
  const rows = list('').flatMap(({ commands }) => commands);

  const marked = rows.flatMap(({ name, current }) => (current === true ? [name] : []));

  expect(marked).toEqual(['feat/two']);
});

it.each([
  ['FOUR', ['docs/four']],
  ['three fix', ['fix/three']],
  ['lagotto', []],
  ['feat', ['feat/one', 'feat/five', 'feat/six', 'feat/seven', 'feat/merged', 'feat/two']],
  ['main', ['main']],
  ['nothing', []],
])('finds every branch by the words %s, the current one last', (query, names) => {
  expect(namesIn(list(query))).toEqual({ Lagotto: names });
});

it('finds a branch by its folder, and shows that name', () => {
  expect(list('forty')[0]?.commands).toMatchObject([
    { name: 'chore/tidy', note: 'review-forty', marks: { name: [], note: [7, 8, 9, 10, 11] } },
  ]);
});

it('marks the letters that typing found', () => {
  expect(list('two')[0]?.commands).toMatchObject([{ marks: { name: [5, 6, 7], note: [] } }]);
});

it('says that a branch is gone from the remote', () => {
  expect(list('merged')[0]?.commands).toMatchObject([{ detail: 'Remote deleted · 9 min' }]);
});

it.each([
  [-5 * minute, 'now'],
  [0, 'now'],
  [minute, '1 min'],
  [59 * minute, '59 min'],
  [60 * minute, '1 h'],
  [24 * 60 * minute, '1 d'],
  [364 * 24 * 60 * minute, '364 d'],
  [800 * 24 * 60 * minute, '2 y'],
])('says how long ago %i was as %s', (age, words) => {
  expect(ageOf(now - age, now)).toBe(words);
});
