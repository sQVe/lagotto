import { expect, it } from 'vitest';

import { relevantBranches } from './branchList.ts';
import type { ListedBranch } from './review.ts';

const day = 86_400_000;
const now = 100 * day;

const branch = (name: string, own: Partial<ListedBranch> = {}): ListedBranch => ({
  folder: '/work/' + name,
  name,
  isDetached: false,
  commit: name,
  isAhead: true,
  isEdited: false,
  remote: 'there',
  changed: now - day,
  made: now - day,
  comments: 0,
  ...own,
});

const list = (branches: readonly ListedBranch[], ...opened: readonly string[]) =>
  relevantBranches(branches, {
    now,
    opened: opened.map((name) => '/work/' + name),
  }).map(({ name }) => name);

it.each([
  ['has commits of its own', {}, true],
  ['has only edits', { isAhead: false, isEdited: true }, true],
  ['has no changes', { isAhead: false }, false],
  ['has no default branch to compare with', { isAhead: null }, true],
  ['was never pushed', { remote: 'none' }, true],
  ['is gone from the remote', { remote: 'deleted' }, false],
  ['is gone from the remote but has edits', { remote: 'deleted', isEdited: true }, true],
  ['changed seven days ago', { changed: now - 7 * day }, true],
  ['changed before that', { changed: now - 7 * day - 1 }, false],
  ['has no branch', { isDetached: true }, false],
] as const)('lists a worktree that %s: %o', (_, own, isListed) => {
  const listed = isListed ? ['topic'] : [];

  expect(list([branch('topic', own)])).toEqual(listed);
});

it('keeps one that the reader opened, also when it is old or has no branch', () => {
  const old = branch('old', { changed: 0 });
  const detached = branch('detached', { isDetached: true });

  expect(list([old, detached], 'old', 'detached')).toEqual(['old', 'detached']);
});

it('leaves out one that the reader opened when it has no changes or was merged', () => {
  const same = branch('same', { isAhead: false });
  const merged = branch('merged', { remote: 'deleted' });

  expect(list([same, merged], 'same', 'merged')).toEqual([]);
});

it('puts those that the reader opened first, and then the newest', () => {
  const older = branch('older', { changed: now - 3 * day });
  const newer = branch('newer', { changed: now - 2 * day });
  const opened = branch('opened', { changed: now - 6 * day });
  const last = branch('last', { changed: now - 5 * day });

  expect(list([older, opened, newer, last], 'last', 'opened')).toEqual([
    'last',
    'opened',
    'newer',
    'older',
  ]);
});

const copies = (one: Partial<ListedBranch>, other: Partial<ListedBranch>) => [
  branch('one', { commit: 'same', ...one }),
  branch('other', { commit: 'same', ...other }),
];

it.each([
  ['the one that is pushed', copies({ remote: 'none', made: 1 }, { made: 2 }), 'other'],
  ['the oldest of those', copies({ made: 2 }, { made: 1 }), 'other'],
])('lists copies of one commit once, as %s', (_, branches, kept) => {
  expect(list(branches)).toEqual([kept]);
});

it('lists the copy that the reader opened', () => {
  expect(list(copies({ made: 1 }, { made: 2, remote: 'none' }), 'other')).toEqual(['other']);
});

it('lists a copy of the one that the reader opened, when that one has edits', () => {
  const both = copies({ isEdited: true }, {});

  expect(list(both, 'one')).toEqual(['one', 'other']);
});

it('lists a copy with edits of its own', () => {
  const both = copies({ changed: now }, { isEdited: true });

  expect(list(both)).toEqual(['one', 'other']);
});
