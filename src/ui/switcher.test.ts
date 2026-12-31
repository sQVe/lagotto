import { expect, it } from 'vitest';

import type { ListedBranch, Repository } from '../core/review.ts';
import type { NewProject, Work } from '../core/t3/work.ts';
import { ageOf } from './branchRow/branchRow.ts';
import { closedSwitcher, firstPick, listGroups, nextToCount } from './switcher.ts';
import type { Switcher } from './switcher.ts';

interface Asked {
  readonly visited?: readonly string[];
  readonly projects?: readonly (typeof Repository.Type)[];
  readonly openedProject?: string;
  readonly work?: readonly Work[];
  readonly newProjects?: readonly NewProject[];
}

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

const project = (name: string, own: Partial<typeof Repository.Type> = {}) => ({
  folder: '/repos/' + name,
  name,
  path: '~/' + name,
  current: false,
  ...own,
});

const remote = 'example.com/acme/lagotto';
const lagotto = project('Lagotto', { current: true });

const foundIn = (some: readonly ListedBranch[], { folder } = lagotto) => ({
  repository: folder,
  branches: some,
  now,
});

const listIn = (
  state: Partial<typeof Switcher.Type>,
  folder: string,
  { visited = [], projects = [lagotto], openedProject, work = [], newProjects = [] }: Asked = {},
) =>
  listGroups<string>(
    { ...closedSwitcher, ...state },
    { folder, visited, projects, work, newProjects },
    {
      picked: (picked) => picked,
      pickedAway: ({ branch: name }) => 'get ' + name,
      pickedNew: (added) => 'add ' + added,
      named: (name) => 'name ' + name,
      openedProject,
    },
  );

const list = (query: string, visited: readonly string[] = [], folder = '/work/feat-two') =>
  listIn({ found: [foundIn(branches)], query }, folder, { visited });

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
  ['work', []],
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

  const [row] = listIn({ found: [foundIn(listed)] }, '/work/other').flatMap(
    ({ commands }) => commands,
  );

  expect(row?.mark !== undefined).toBe(isMarked);
});

it('does not mark the one on screen, which says it by itself', () => {
  const listed = [branch('feat/two', 5, { seen: { at: 0, isOutdated: true } })];

  const [row] = listIn({ found: [foundIn(listed)] }, '/work/feat-two').flatMap(
    ({ commands }) => commands,
  );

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

  expect(namesIn(listIn({ found: [foundIn(listed)] }, '/work/feat-now'))).toEqual({
    Recent: ['feat/later', 'feat/earlier'],
    Lagotto: ['feat/now', 'feat/new'],
  });
});

it('lists the changed ones that were opened before the quiet ones, after the one on screen', () => {
  const quiet = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((name, index) =>
    branch(name, 10, { seen: seenAt(now - index * minute) }),
  );

  const changed = branch('changed', 1, { seen: { at: now - day, isOutdated: true } });
  const found = [foundIn([...quiet, changed])];

  expect(namesIn(listIn({ found }, '/work/a'))).toEqual({
    Recent: ['b', 'c', 'd'],
    Lagotto: ['a', 'changed', 'e', 'f', 'g'],
  });
});

it.each([
  [0, undefined],
  [1, '1 comment'],
  [12, '12 comments'],
] as const)('says that a branch has %i comments: %s', (comments, says) => {
  const [row] = listIn(
    { found: [foundIn([branch('feat/one', 5, { comments })])] },
    '/work/other',
  ).flatMap(({ commands }) => commands);

  expect(row?.count?.says).toBe(says);
});

it('says how many files are left, and keeps the room for it until that is known', () => {
  const [group] = listIn(
    {
      found: [foundIn(branches)],
      query: 'feat',
      left: [
        { folder: '/work/feat-one', left: 9 },
        { folder: '/work/feat-two', left: 1 },
      ],
    },
    '/work/main',
  );

  const rows = group?.commands ?? [];

  expect(Object.fromEntries(rows.map(({ name, aside }) => [name, aside]))).toMatchObject({
    'feat/one': '9 files left',
    'feat/two': '1 file left',
    'feat/five': '',
  });
});

it('shows all branches of the only project once its name is filled in', () => {
  const found = [foundIn([branch('feat/one', 1), branch('fix/two', 2)])];

  expect(namesIn(listIn({ found, query: 'Lagotto ' }, '/work/other'))).toEqual({
    Lagotto: ['feat/one', 'fix/two'],
  });
});

it('counts every row from the top, each once', () => {
  const place = { folder: '/work/main', visited: [], projects: [lagotto], work: [] };
  const many = Array.from({ length: 30 }, (_, index) => branch('fix/' + index, index));
  const open = { ...closedSwitcher, open: true, found: [foundIn(many)] };
  const typed = { ...open, query: 'fix' };

  expect(nextToCount(open, place)).toBe('/work/fix-0');
  expect(nextToCount({ ...open, counted: ['/work/fix-0'] }, place)).toBe('/work/fix-1');
  expect(nextToCount({ ...open, open: false }, place)).toBeUndefined();
  expect(nextToCount(typed, { ...place, folder: '/work/fix-7' })).toBe('/work/fix-7');

  const all = many.map(({ folder }) => folder);
  expect(nextToCount({ ...typed, counted: all.slice(0, -1) }, place)).toBe('/work/fix-29');
  expect(nextToCount({ ...typed, counted: all }, place)).toBeUndefined();
});

const shop = project('shop');
const calm = project('calm');
const projects = [calm, lagotto, shop];

const inAll = [
  foundIn([branch('main', 9, { folder: '/calm/main', isAhead: false })], calm),
  foundIn([branch('feat/one', 1), branch('feat/two', 2)]),
  foundIn(
    ['a', 'b', 'c', 'd', 'e'].map((name, index) =>
      branch(name, index, { folder: '/shop/' + name }),
    ),
    shop,
  ),
];

const seenIn = (name: string, minutes: number) =>
  branch(name, 1, { folder: '/shop/' + name, seen: seenAt(now - minutes * minute) });

it('lists every project once, the open one first and then by when the reader was there', () => {
  const found = [...inAll.slice(0, 2), foundIn([seenIn('a', 9), seenIn('b', 8)], shop)];
  const place = { projects, visited: ['/work/feat-one', '/work/gone'] };
  const groups = listIn({ found }, '/work/feat-two', place);

  expect(namesIn(groups)).toEqual({
    Recent: ['Lagotto', 'shop'],
    'In T3': [],
    Projects: ['Lagotto', 'shop', 'calm'],
  });

  expect(groups.at(-1)?.commands).toMatchObject([
    { current: true, message: 'name Lagotto' },
    { note: 'b', message: '/shop/b' },
    { detail: 'Show branches', message: 'name calm' },
  ]);
});

it('goes on with the last review of a project, also one from long ago', () => {
  const old = [seenIn('a', 90 * 1440), seenIn('b', 80 * 1440), branch('new', 1)];
  const found = [...inAll.slice(0, 2), foundIn(old, shop)];
  const state = { ...closedSwitcher, found, query: 'sho' };
  const place = { folder: '/work/feat-two', visited: [], projects, work: [] };
  const [first] = listIn(state, place.folder, { projects });

  expect(first).toMatchObject({
    name: 'Projects',
    commands: [{ name: 'shop', note: 'Continue b', message: '/shop/b' }],
  });

  expect(firstPick(state, place)).toEqual({ folder: '/shop/b' });

  // What the reader opened since the list was read counts too.
  expect(firstPick(state, { ...place, visited: ['/shop/a'] })).toEqual({ folder: '/shop/a' });
});

it('shows the branches of a project where the reader never was, and not the newest one', () => {
  const state = { ...closedSwitcher, found: inAll, query: 'sho' };
  const place = { folder: '/work/feat-two', visited: [], projects, work: [] };

  expect(firstPick(state, place)).toEqual({ named: 'shop' });
  expect(firstPick({ ...state, query: 'shop ' }, place)).toEqual({ folder: '/shop/a' });
});

it.each([minute, 8 * day])(
  'goes back after a restart to a branch without changes, %i ago',
  (ago) => {
    const seen = { folder: '/calm/main', isAhead: false, seen: seenAt(now - ago) };
    const main = foundIn([branch('main', 9, seen)], calm);
    const found = [main, inAll[1], foundIn([seenIn('a', 9 * 1440)], shop)];
    const state = { ...closedSwitcher, found: found.filter((one) => one !== undefined) };
    const place = { folder: '/work/feat-two', visited: [], projects, work: [] };

    expect(firstPick(state, place)).toEqual({ folder: '/calm/main' });
  },
);

it('goes to the project with the whole name, not to one that only starts with it', () => {
  const web = project('shop-web');
  const seen = branch('new', 1, { folder: '/web/new', seen: seenAt(now) });
  const state = { ...closedSwitcher, found: [...inAll, foundIn([seen], web)] };
  const place = { folder: '/work/feat-two', visited: [], projects: [...projects, web], work: [] };

  expect(firstPick({ ...state, query: 'sho' }, place)).toEqual({ folder: '/web/new' });
  expect(firstPick({ ...state, query: 'shop' }, place)).toEqual({ named: 'shop' });
  expect(firstPick({ ...state, query: 'shop ' }, place)).toEqual({ folder: '/shop/a' });
  expect(firstPick({ ...state, query: 'shop web' }, place)).toEqual({ folder: '/web/new' });
});

it('lists the branches of the whole name first, not those of a name inside it', () => {
  const web = project('shop web');
  const here = foundIn([branch('web', 1, { folder: '/shop/web' })], shop);
  const there = foundIn([branch('new', 1, { folder: '/web/new' })], web);
  const state = { ...closedSwitcher, found: [foundIn(branches), here, there], query: 'shop web ' };
  const place = { folder: '/work/feat-two', visited: [], projects: [...projects, web], work: [] };

  expect(firstPick({ ...state, gaveUp: true }, place)).toEqual({ folder: '/web/new' });
});

it('puts a project that only has the letters inside its name after the branches', () => {
  const found = [...inAll.slice(0, 2), foundIn([branch('hop', 1, { folder: '/shop/x' })], shop)];
  const groups = listIn({ found, query: 'hop' }, '/work/feat-two', { projects });
  const filled = groups.filter(({ commands }) => commands.length > 0);

  expect(filled.map(({ name }) => name)).toEqual(['shop', 'Projects']);
});

it('ends with a way to open another project, but not among the matches of a search', () => {
  const listed = { found: inAll };
  const asked = { projects, openedProject: 'open' };

  const browsing = listIn(listed, '/work/feat-two', asked);

  expect(browsing.at(-1)?.commands).toMatchObject([{ name: 'Open project…', message: 'open' }]);

  const found = listIn({ ...listed, query: 'open' }, '/work/feat-two', asked);
  const names = found.flatMap(({ commands }) => commands.map(({ name }) => name));

  expect(names).not.toContain('Open project…');
});

it('still says how to find a branch when only the way to another project is left', () => {
  const quiet = [branch('main', 8, { isAhead: false })];
  const groups = listIn({ found: [foundIn(quiet)] }, '/work/main', { openedProject: 'open' });

  expect(groups.at(-1)?.commands).toMatchObject([
    { name: 'No branch has new changes. Type to find another.', disabled: true },
    { name: 'Open project…' },
  ]);
});

it('says which other project a recent branch is in', () => {
  const visited = ['/shop/d', '/work/feat-one'];
  const [recent] = listIn({ found: inAll }, '/work/feat-two', { visited, projects });

  expect(recent?.commands.map(({ name, note }) => [name, note])).toEqual([
    ['shop', 'd'],
    ['Lagotto', 'feat/one'],
  ]);
});

it.each([
  ['shop', { Projects: ['shop'], shop: ['a', 'b', 'c', 'd', 'e'] }],
  ['shop ', { shop: ['a', 'b', 'c', 'd', 'e'] }],
  ['shop d', { shop: ['d'] }],
  ['calm', { Projects: ['calm'], calm: ['main'] }],
])('finds branches by the name of their project: %s', (query, names) => {
  const groups = listIn({ found: inAll, query }, '/work/feat-two', { projects });

  expect(namesIn(groups.filter(({ commands }) => commands.length > 0))).toEqual(names);
});

it('finds the only project by a part of the name that the reader gave it', () => {
  const renamed = { ...lagotto, name: 'Blue Fjord', folderName: 'lagotto' };
  const found = [foundIn([branch('feat/one', 1)])];
  const groups = listIn({ found, query: 'fjord' }, '/work/main', { projects: [renamed] });

  expect(namesIn(groups.filter(({ commands }) => commands.length > 0))).toEqual({
    'Blue Fjord': ['feat/one'],
  });
});

it('says where projects are that have the same name', () => {
  const same = project('shop', { folder: '/repos/old-shop', path: '~/old/shop' });

  const groups = listIn({ found: inAll }, '/work/feat-two', {
    projects: [lagotto, shop, same],
  });

  expect(namesIn(groups)['Projects']).toEqual(['Lagotto', 'shop · ~/shop', 'shop · ~/old/shop']);
});

it('lists nothing until the branches of the open project are known', () => {
  const found = inAll.filter(({ repository }) => repository !== lagotto.folder);

  expect(listIn({ found }, '/work/feat-two', { projects })).toEqual([]);
});

it('says why the open project cannot be read, above the others', () => {
  const found = inAll.filter(({ repository }) => repository !== lagotto.folder);
  const problem = 'Git could not list the worktrees.';
  const groups = listIn({ found, problem }, '/work/feat-two', { projects });

  expect(groups[0]).toMatchObject({
    name: 'Lagotto',
    menu: { 'data-menu-path': lagotto.folder },
    commands: [{ name: problem, disabled: true }],
  });

  expect(namesIn(groups)).toMatchObject({ Projects: ['Lagotto', 'calm', 'shop'] });
});

it('puts the one on screen after the matches in other projects', () => {
  const others = foundIn([branch('feat/two', 5, { folder: '/shop/two' })], shop);
  const own = foundIn([branch('feat/two', 5)]);
  const groups = listIn({ found: [own, others], query: 'two' }, '/work/feat-two', { projects });

  expect(groups.flatMap(({ commands }) => commands.map(({ message }) => message))).toEqual([
    '/shop/two',
    '/work/feat-two',
  ]);
});

it('keeps a row the same one when it moves to another group', () => {
  const [recent] = listIn({ found: inAll }, '/work/feat-two', { visited: ['/shop/d'], projects });

  expect(recent?.commands[0]?.id).toBe('/shop/d');
});

it('waits for the project that the reader was in before, so that Enter goes back to it', () => {
  const [own, others] = [inAll[1], inAll[2]].filter((listed) => listed !== undefined);
  const known = own === undefined ? [] : [{ ...own, before: shop.folder }];
  const finding = [calm.folder, shop.folder];

  expect(listIn({ found: known, finding }, '/work/feat-two', { projects })).toEqual([]);
  expect(listIn({ found: known }, '/work/feat-two', { projects })).not.toEqual([]);

  const all = others === undefined ? known : [...known, others];

  expect(
    listIn({ found: all, finding: [calm.folder] }, '/work/feat-two', { projects }),
  ).not.toEqual([]);
});

it('puts the branches with work first when the project is named like its folder', () => {
  const found = [
    foundIn(
      [branch('main', 1, { folder: '/repos/shop', isAhead: false }), branch('work', 9)],
      shop,
    ),
    foundIn([]),
  ];

  const groups = listIn({ found, query: 'shop' }, '/work/feat-two', { projects });

  expect(namesIn(groups)).toMatchObject({ shop: ['work', 'main'] });
});

it('says why the open project cannot be read after what the reader finds', () => {
  const problem = 'Git could not list the worktrees.';
  const found = inAll.filter(({ repository }) => repository !== lagotto.folder);
  const groups = listIn({ found, problem, query: 'a' }, '/work/feat-two', { projects });
  const filled = groups.filter(({ commands }) => commands.length > 0);

  expect(filled[0]).toMatchObject({ name: 'shop' });
  expect(filled.at(-1)).toMatchObject({ commands: [{ name: problem, disabled: true }] });
});

const findNames = (query: string) => {
  const own = [branch('fix/one', 1), branch('feat/two', 2), branch('go-mod', 3)];
  const byFolder = branch('fix/three', 4, { folder: '/work/go-try' });
  const other = branch('go-pay', 5, { folder: '/shop/go-pay' });

  const found = [foundIn([...own, byFolder]), foundIn([other], shop)];

  return namesIn(listIn({ found, query }, '/work/main', { projects }));
};

it('puts what has the words itself before what only its project has', () => {
  const inLagotto = ['go-mod', 'fix/three', 'fix/one', 'feat/two'];

  expect(findNames('go')).toEqual({ Lagotto: inLagotto, shop: ['go-pay'] });
  expect(findNames('lagotto go')).toMatchObject({ Lagotto: inLagotto });
});

it('starts with the project that has the best match, or that is named whole', () => {
  expect(Object.keys(findNames('lagotto'))[0]).toBe('Lagotto');

  const found = [
    foundIn([branch('fix/one', 1)]),
    foundIn([branch('go-pay', 2, { folder: '/shop/go-pay' })], shop),
  ];

  const names = namesIn(listIn({ found, query: 'go' }, '/work/main', { projects }));

  expect(Object.keys(names)).toEqual(['shop', 'Lagotto']);
});

it('shows the folder of a branch only when that is what the words found', () => {
  const found = [
    foundIn([branch('go-mod', 1), branch('fix/one', 2, { folder: '/work/Lagotto-one' })]),
  ];

  const rows = listIn({ found, query: 'lagotto' }, '/work/main', { projects });

  expect(rows.flatMap(({ commands }) => commands.map(({ note }) => note))).toEqual([
    undefined,
    undefined,
  ]);
});

it('puts what a word starts before what only has its letters inside', () => {
  const found = [
    foundIn([branch('feat/cargo-list', 1), branch('fix/ago', 2)]),
    foundIn([branch('go-live', 3, { folder: '/shop/three' })], shop),
  ];

  const [first, second] = listIn({ found, query: 'go' }, '/work/main', { projects });

  expect([first?.name, second?.name]).toEqual(['shop', 'Lagotto']);
});

it('finds two projects with the same name by a folder, not by letters inside one', () => {
  const twins = ['one', 'two'].map((name) => ({
    folder: '/lagotto/' + name + '/api/.git',
    name: 'api',
    path: '/lagotto/' + name + '/api',
    current: name === 'one',
  }));

  const found = twins.flatMap((twin, index) => [
    foundIn([branch('fix/pay', index, { folder: '/copies/' + index })], twin),
  ]);

  const search = (query: string) =>
    listIn({ found, query }, '/elsewhere', { projects: twins }).filter(
      ({ commands }) => commands.length > 0,
    );

  const named = search('two').map(({ name }) => name);

  expect(search('go')).toEqual([]);
  expect(named).toEqual(['Projects', 'api · /lagotto/two/api']);
});

it('waits only for the project that the open one was reached from', () => {
  const own = foundIn([branch('feat/one', 1)]);
  const late = { ...foundIn([branch('a', 2)], shop), before: calm.folder };
  const listed = listIn({ found: [own, late], finding: [calm.folder] }, '/work/main', { projects });

  expect(listed).not.toEqual([]);
});

it('keeps the path of a picked project when names match', () => {
  const twin = project('shop', { folder: '/other/shop', path: '~/shop backup/shop' });
  const found = [...inAll, foundIn([branch('a', 1)], twin)];
  const place = { projects: [...projects, twin] };
  const groups = listIn({ found }, '/work/feat-two', place);
  const rows = groups.flatMap(({ commands }) => commands);
  const picked = rows.find(({ name }) => name === 'shop · ~/shop backup/shop');
  const query = picked?.message.replace(/^name /u, '') + ' a';
  const matches = listIn({ found, query }, '/work/feat-two', place);

  expect(matches.flatMap(({ commands }) => commands.map(({ message }) => message))).toEqual([
    '/work/a',
  ]);
});

it('keeps a project reachable when every relevant branch is in Recent', () => {
  const found = [foundIn(branches), foundIn([branch('only', 1)], shop)];
  const place = { projects, visited: ['/work/only'] };
  const groups = listIn({ found }, '/work/main', place);

  expect(namesIn(groups)['Projects']).toContain('shop');
});

it('does not offer a partial match while a matching project has yet to answer', () => {
  const found = [foundIn([branch('shop-fix', 1)])];
  const finding = [shop.folder];

  expect(listIn({ found, finding, query: 'shop' }, '/work/main', { projects })).toEqual([]);
});

it.each(['', 'e'])('gives every project its own right-click menu, after typing “%s”', (query) => {
  const store = project('store');
  const quiet = project('quiet');
  const old = branch('old', 9, { isAhead: false });

  const found = [
    foundIn(branches),
    foundIn([branch('feat/cart', 1)], store),
    foundIn([old], quiet),
  ];

  const groups = listIn({ found, query }, '/work/feat-two', {
    projects: [lagotto, store, quiet],
  });

  // The dialog leaves out a group without rows.
  const drawn = groups.filter(({ commands }) => commands.length > 0);
  const rows = drawn.flatMap(({ commands }) => commands);
  const folders = [...drawn, ...rows].flatMap(({ menu }) => menu?.['data-menu-path'] ?? []);

  // In a search, a project has its own row and the heading above its branches.
  const each = Array.from(new Set(folders));

  expect(each.toSorted()).toEqual(['/repos/Lagotto', '/repos/quiet', '/repos/store']);
});

it('has no menu for the open project before its folder is known', () => {
  const unknown = project('Branches', { folder: '', current: true });

  const groups = listIn({ found: [foundIn(branches, unknown)] }, '/work/feat-two', {
    projects: [unknown],
  });

  expect(groups.map(({ menu }) => menu)).toEqual([undefined, undefined]);
});

const threadIn = (name: string, title: string, state: Work['state'] = 'idle'): Work => ({
  state,
  title,
  folder: '/work/' + name.replaceAll('/', '-'),
});

const elsewhere = (name: string, computer: string, repository = lagotto.folder): Work => ({
  state: 'idle',
  title: 'About ' + name,
  elsewhere: { computer, repository, remote, branch: name },
});

const inT3 = (groups: ReturnType<typeof list>) =>
  groups.filter(({ name }) => name === 'In T3').flatMap(({ commands }) => commands);

const allFound = { found: [foundIn(branches)] };

it('lists the branches in T3 after the one to go back to, and each once', () => {
  const work = [
    threadIn('feat/two', 'On screen'),
    threadIn('main', 'Clean up'),
    threadIn('feat/six', 'Sixth', 'works'),
    threadIn('main', 'Older', 'works'),
  ];

  const groups = listIn(allFound, '/work/feat-two', { work, visited: ['/work/feat-six'] });

  expect(groups[0]).toMatchObject({
    name: 'Recent',
    commands: [{ name: 'feat/six', status: { says: 'Working' } }],
  });

  const rows = inT3(groups).map(({ name, note, status }) => [name, note, status?.says]);

  expect(rows).toEqual([['main', 'Clean up', 'Working']]);

  const names = groups.flatMap(({ commands }) => commands.map(({ name }) => name));

  expect(names.filter((name) => name === 'feat/six')).toHaveLength(1);
});

it('leaves out idle branches first when T3 has many', () => {
  const idle = branches.map(({ name, folder }): Work => ({ state: 'idle', title: name, folder }));
  const busy = idle.map((one, index) => (index === 9 ? { ...one, state: 'works' as const } : one));
  const [before, after] = [idle, busy].map((work) => inT3(listIn(allFound, '/', { work })));

  const firstOnes = before?.slice(0, 2);

  expect(before).toHaveLength(3);
  expect(after).toEqual([...(firstOnes ?? []), expect.objectContaining({ name: 'chore/tidy' })]);
});

it('names the project of a branch in T3 that is not in the open one', () => {
  const cart = branch('feat/cart', 1, { folder: '/work/cart' });
  const found = [foundIn(branches), foundIn([cart], shop)];
  const work = [threadIn('cart', 'Fix the cart')];

  expect(inT3(listIn({ found }, '/work/feat-two', { work, projects }))).toMatchObject([
    { name: 'shop', note: 'Fix the cart' },
  ]);
});

it('finds a branch by the title of each of its threads, and shows that one', () => {
  const away = elsewhere('feat/away', 'laptop');

  const work = [
    threadIn('feat/five', 'Paint the door'),
    threadIn('feat/five', 'Sweep the porch'),
    { ...away, title: 'Mow the lawn' },
    { ...away, title: 'Rake the leaves' },
  ];

  const find = (query: string) => listIn({ ...allFound, query }, '/work/feat-two', { work });
  const groups = find('porch');

  expect(namesIn(groups)).toEqual({ Lagotto: ['feat/five'] });
  expect(groups[0]?.commands[0]).toMatchObject({ note: 'Sweep the porch' });

  const found = find('leaves').flatMap(({ commands }) => commands);

  expect(found).toMatchObject([{ name: 'feat/away', note: 'Rake the leaves' }]);
});

it('waits for every project before it says which branch in T3 comes first', () => {
  const state = { ...allFound, finding: [shop.folder] };

  expect(listIn(state, '/work/feat-two', { projects })).not.toEqual([]);

  const asked = { projects, work: [threadIn('feat/five', 'Five')] };

  expect(listIn(state, '/work/feat-two', asked)).toEqual([]);
  expect(listIn({ ...state, gaveUp: true }, '/work/feat-two', asked)).not.toEqual([]);
});

it('says what T3 does on a branch that is found', () => {
  const work = [threadIn('fix/three', 'Three', 'works')];
  const [group] = listIn({ ...allFound, query: 'three' }, '/work/feat-two', { work });

  expect(group?.commands[0]?.status?.says).toBe('Working');
});

it('lists the branches that only other computers have once, after those that are here', () => {
  const work = [
    elsewhere('feat/away', 'laptop'),
    elsewhere('feat/one', 'laptop'),
    elsewhere('feat/away', 'server'),
    // What is here is not known yet.
    elsewhere('feat/shop', 'laptop', shop.folder),
  ];

  const asked = { work, projects };

  expect(inT3(listIn(allFound, '/work/feat-two', asked))).toMatchObject([
    { name: 'Lagotto', note: 'About feat/one', status: { says: 'Idle · laptop' } },
    {
      name: 'Lagotto',
      note: 'About feat/away',
      detail: 'Check out here',
      message: 'get feat/away',
      status: { says: 'Idle · laptop' },
    },
  ]);

  expect(namesIn(listIn({ ...allFound, query: 'about away' }, '/', asked))).toMatchObject({
    'On other computers': ['feat/away'],
  });

  expect(namesIn(listIn({ ...allFound, query: 'five' }, '/', asked))).not.toHaveProperty(
    'On other computers',
  );
});

it('never starts with a branch that Enter would check out', () => {
  const groups = listIn(allFound, '/work/feat-two', { work: [elsewhere('feat/away', 'laptop')] });

  expect(groups.findIndex(({ name }) => name === 'In T3')).toBeGreaterThan(0);
  expect(groups.flatMap(({ commands }) => commands)[0]?.name).not.toBe('feat/away');
});

it('starts with the branch on screen when only another computer has something to review', () => {
  const work = [elsewhere('feat/away', 'laptop')];
  const clean = { found: [foundIn([branch('main', 1, { isAhead: false })])] };
  const listed = listIn(clean, '/work/main', { work }).flatMap(({ commands }) => commands);

  expect(listed.map(({ name }) => name)).toEqual(['main', 'feat/away']);
  // The branch on screen was not found, so Enter would check the other one out.
  expect(inT3(listIn(clean, '/work/gone', { work }))).toEqual([]);
});

it('leaves out idle ones on other computers too, from all projects', () => {
  const idle = branches.map(({ name, folder }): Work => ({ state: 'idle', title: name, folder }));
  const away = ['a', 'b', 'c'].map((name) => elsewhere(name, 'laptop'));
  const works = { ...elsewhere('feat/shop', 'laptop', shop.folder), state: 'works' as const };
  const found = [foundIn(branches), foundIn([], shop)];
  const work = [...idle.slice(0, 1), ...away, works];
  const notes = inT3(listIn({ found }, '/', { work, projects })).map(({ note }) => note);

  expect(notes).toEqual(['feat/one', 'About a', 'About feat/shop']);
});

it('does not offer the branches of a project that was removed meanwhile', () => {
  const work = [elsewhere('feat/away', 'laptop')];
  const others = projects.filter(({ folder }) => folder !== lagotto.folder);

  expect(inT3(listIn(allFound, '/', { work, projects: others }))).toEqual([]);
});

it('gets one branch at a time', () => {
  const work = [elsewhere('feat/away', 'laptop'), elsewhere('feat/far', 'laptop')];
  const own = { repository: lagotto.folder, remote, branch: 'feat/far' };

  const rowsWith = (problem: string | undefined) =>
    inT3(
      listIn({ ...allFound, checkingOut: { ...own, isLeft: false, problem } }, '/', { work }),
    ).map(({ detail, disabled }) => [detail, disabled]);

  expect(rowsWith(undefined)).toEqual([
    ['Check out here', true],
    ['Checking out…', true],
  ]);

  expect(rowsWith('It is not pushed yet.')).toEqual([
    ['Check out here', false],
    ['Check out here', false],
  ]);
});

const shed: NewProject = {
  name: 'shed',
  folder: '/code/shed/main',
  path: '~/code/shed/main',
  threads: [
    { state: 'idle', title: 'Sort the nails', computer: 'server' },
    { state: 'works', title: 'Oil the hinge', folder: '/code/shed/hinge' },
  ],
};

const barn: NewProject = { name: 'barn', folder: '/code/barn', path: '~/code/barn', threads: [] };

it('finds a project that only T3 has by its name and by its threads, after what is here', () => {
  const newProjects = [shed, barn];
  const find = (query: string) => listIn({ ...allFound, query }, '/work/feat-two', { newProjects });
  const rowsFor = (query: string) => find(query).flatMap(({ commands }) => commands);

  expect(rowsFor('barn')).toMatchObject([
    { name: 'Add barn', note: '~/code/barn', message: 'add /code/barn' },
  ]);

  // It opens where the agent of that thread works, if that is on this computer.
  expect(rowsFor('oil the hinge')).toMatchObject([
    { note: '~/code/shed/main · Oil the hinge', message: 'add /code/shed/hinge' },
  ]);

  expect(rowsFor('nails')).toMatchObject([
    {
      name: 'Add shed',
      note: '~/code/shed/main · Sort the nails',
      status: { says: 'Idle · server' },
      message: 'add /code/shed/main',
    },
  ]);

  const names = rowsFor('s').map(({ name }) => name);

  expect(names.length).toBeGreaterThan(1);
  expect(names.at(-1)).toBe('Add shed');
});

it('lists a project that only T3 has before typing when it has a thread, but never first', () => {
  const asked = { newProjects: [barn, shed] };
  const groups = listIn(allFound, '/work/feat-two', asked);

  expect(inT3(groups)).toMatchObject([
    { name: 'shed', note: 'Oil the hinge', detail: 'Add', status: { says: 'Working' } },
  ]);

  expect(groups.flatMap(({ commands }) => commands)[0]?.name).not.toBe('shed');

  const clean = { found: [foundIn([branch('main', 1, { isAhead: false })])] };
  const [first] = listIn(clean, '/work/main', asked).flatMap(({ commands }) => commands);

  expect(first?.name).toBe('main');
});

it('does not offer a project whose folder is one of the worktrees here', () => {
  const newProjects = [{ ...shed, folder: '/work/main' }];

  expect(inT3(listIn(allFound, '/work/feat-two', { newProjects }))).toEqual([]);
});

it('starts with a project to add that is named whole, before a longer name here', () => {
  const longer = project('shed-tools');
  const found = [foundIn(branches), foundIn([seenIn('a', 1)], longer)];
  const place = { folder: '/', visited: [], work: [], newProjects: [shed] };
  const state = { ...closedSwitcher, found };
  const both = { ...place, projects: [lagotto, longer] };

  expect(firstPick({ ...state, query: 'she' }, both)).toEqual({ folder: '/shop/a' });
  expect(firstPick({ ...state, query: 'Shed' }, both)).toEqual({ added: '/code/shed/hinge' });
});

it('picks a project to add only when nothing here matches', () => {
  const place = { folder: '/', visited: [], projects: [lagotto], work: [], newProjects: [shed] };
  const state = { ...closedSwitcher, ...allFound };

  expect(firstPick({ ...state, query: 'shed' }, place)).toEqual({ added: '/code/shed/hinge' });
  expect(firstPick({ ...state, query: 's' }, place)).not.toHaveProperty('added');
  expect(firstPick(state, place)).not.toHaveProperty('added');
});
