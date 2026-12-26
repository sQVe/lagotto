import { expect, it } from 'vitest';

import type { ListedBranch } from '../core/review.ts';
import { ageOf, closedSwitcher, listGroups, nextToCount } from './switcher.ts';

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
  comments: 0,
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
  listGroups(
    { found: { branches, now }, query, left: [] },
    { folder, visited, project: 'Lagotto' },
    (picked) => picked,
  );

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

const day = 86_400_000;
const seenAt = (at: number) => ({ at, isOutdated: false });

it.each([
  ['was never opened', {}, false],
  ['changed since the reader was there', { seen: { at: now, isOutdated: true } }, true],
  ['is as the reader left it', { seen: { at: now, isOutdated: false } }, false],
] as const)('marks a branch that %s: %o', (_, own, isMarked) => {
  const listed = [branch('feat/one', 5, own)];

  const [row] = listGroups(
    { found: { branches: listed, now }, query: '', left: [] },
    { folder: '/work/other', visited: [], project: 'Lagotto' },
    (picked) => picked,
  ).flatMap(({ commands }) => commands);

  expect(row?.mark !== undefined).toBe(isMarked);
});

it('does not mark the one on screen, which says it by itself', () => {
  const listed = [branch('feat/two', 5, { seen: { at: 0, isOutdated: true } })];

  const [row] = listGroups(
    { found: { branches: listed, now }, query: '', left: [] },
    { folder: '/work/feat-two', visited: [], project: 'Lagotto' },
    (picked) => picked,
  ).flatMap(({ commands }) => commands);

  expect(row?.mark).toBeUndefined();
});

it('starts with those that were opened before, the last one first', () => {
  const listed = [
    branch('feat/new', 1),
    branch('feat/earlier', 2, { seen: seenAt(now - 2 * day) }),
    branch('feat/later', 3, { seen: seenAt(now - day) }),
    branch('feat/merged', 4, { seen: seenAt(now), remote: 'deleted' }),
    branch('feat/old', 30 * 1440, { seen: seenAt(now - 8 * day) }),
    branch('feat/now', 6, { seen: seenAt(now) }),
  ];

  const place = { folder: '/work/feat-now', visited: [], project: 'Lagotto' };

  expect(
    namesIn(
      listGroups(
        { found: { branches: listed, now }, query: '', left: [] },
        place,
        (picked) => picked,
      ),
    ),
  ).toEqual({
    Recent: ['feat/later', 'feat/earlier'],
    Lagotto: ['feat/now', 'feat/new'],
  });
});

it('lists the changed ones that were opened before the quiet ones, after the one on screen', () => {
  const quiet = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((name, index) =>
    branch(name, 10, { seen: seenAt(now - index * minute) }),
  );

  const changed = branch('changed', 1, { seen: { at: now - day, isOutdated: true } });
  const place = { folder: '/work/a', visited: [], project: 'Lagotto' };
  const found = { branches: [...quiet, changed], now };

  expect(namesIn(listGroups({ found, query: '', left: [] }, place, (picked) => picked))).toEqual({
    Recent: ['b', 'c', 'd'],
    Lagotto: ['a', 'changed', 'e', 'f', 'g'],
  });
});

it.each([
  [0, undefined],
  [1, '1 comment'],
  [12, '12 comments'],
] as const)('says that a branch has %i comments: %s', (comments, says) => {
  const [row] = listGroups(
    { found: { branches: [branch('feat/one', 5, { comments })], now }, query: '', left: [] },
    { folder: '/work/other', visited: [], project: 'Lagotto' },
    (picked) => picked,
  ).flatMap(({ commands }) => commands);

  expect(row?.count?.says).toBe(says);
});

it('says how many files are left, and keeps the room for it until that is known', () => {
  const [group] = listGroups(
    {
      found: { branches, now },
      query: 'feat',
      left: [
        { folder: '/work/feat-one', left: 9 },
        { folder: '/work/feat-two', left: 1 },
      ],
    },
    { folder: '/work/main', visited: [], project: 'Lagotto' },
    (picked) => picked,
  );

  const rows = group?.commands ?? [];

  expect(Object.fromEntries(rows.map(({ name, aside }) => [name, aside]))).toMatchObject({
    'feat/one': '9 files left',
    'feat/two': '1 file left',
    'feat/five': '',
  });
});

it('counts every row from the top, each once', () => {
  const place = { folder: '/work/main', visited: [], project: 'Lagotto' };
  const many = Array.from({ length: 30 }, (_, index) => branch('fix/' + index, index));
  const open = { ...closedSwitcher, open: true, found: { branches: many, now } };
  const typed = { ...open, query: 'fix' };

  expect(nextToCount(open, place)).toBe('/work/fix-0');
  expect(nextToCount({ ...open, counted: ['/work/fix-0'] }, place)).toBe('/work/fix-1');
  expect(nextToCount({ ...open, open: false }, place)).toBeUndefined();
  expect(nextToCount(typed, { ...place, folder: '/work/fix-7' })).toBe('/work/fix-7');

  const all = many.map(({ folder }) => folder);
  expect(nextToCount({ ...typed, counted: all.slice(0, -1) }, place)).toBe('/work/fix-29');
  expect(nextToCount({ ...typed, counted: all }, place)).toBeUndefined();
});
