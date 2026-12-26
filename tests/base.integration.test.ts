import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import { ChildProcessSpawner } from 'effect/process';
import { expect } from 'vitest';

import type { AskedBase } from '../src/core/git/base/base.ts';
import { readReview } from '../src/core/git/git.ts';
import { runGit } from './runGit.ts';

process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

/** A branch `child` on a branch `parent` on `main`, each with a file of its own. */
const prepare = Effect.fn('prepare')(function* () {
  const files = yield* FileSystem.FileSystem;
  const root = yield* files.makeTempDirectoryScoped();
  const git = (...args: string[]) => runGit(root, args);

  const commit = Effect.fnUntraced(function* (name: string) {
    yield* files.writeFileString(root + '/' + name, name + '\n');
    yield* git('add', '.');
    yield* git('commit', '-qm', name);

    return yield* git('rev-parse', 'HEAD');
  });

  yield* git('init', '-q', '-b', 'main');
  yield* commit('first.txt');
  yield* git('checkout', '-qb', 'parent');
  const tip = yield* commit('parent.txt');
  yield* git('checkout', '-qb', 'child');
  yield* commit('child.txt');

  const read = (saved?: AskedBase) => readReview(root, () => Effect.succeed(saved));

  return { files, root, git, commit, tip, read };
});

type Step = (
  repository: Effect.Success<ReturnType<typeof prepare>>,
) => ReturnType<Effect.Success<ReturnType<typeof prepare>>['git']>;

const namesOf = ({ files }: { files: readonly { readonly path: string }[] }) =>
  files.map(({ path }) => path).toSorted();

const own = ['child.txt'];
const both = ['child.txt', 'parent.txt'];

const cases: readonly (readonly [
  string,
  Step,
  { base: string; files: string[]; left?: object },
])[] = [
  ['nothing', () => Effect.succeed(''), { base: 'parent', files: own }],
  [
    'new commits',
    ({ git, commit }) =>
      git('checkout', '-q', 'parent').pipe(
        Effect.andThen(commit('later.txt')),
        Effect.andThen(git('checkout', '-q', 'child')),
      ),
    { base: 'parent', files: own },
  ],
  [
    'an amended commit',
    ({ git }) =>
      git('checkout', '-q', 'parent').pipe(
        Effect.andThen(git('commit', '-q', '--amend', '-m', 'Amended')),
        Effect.andThen(git('checkout', '-q', 'child')),
      ),
    { base: 'parent', files: own },
  ],
  ['being deleted', ({ git }) => git('branch', '-qD', 'parent'), { base: 'parent', files: own }],
  [
    'a squash merge',
    ({ git }) =>
      git('checkout', '-q', 'main').pipe(
        Effect.andThen(git('merge', '-q', '--squash', 'parent')),
        Effect.andThen(git('commit', '-qm', 'Squashed')),
        Effect.andThen(git('branch', '-qD', 'parent')),
        Effect.andThen(git('checkout', '-q', 'child')),
      ),
    { base: 'parent', files: own },
  ],
  [
    'a squash merge and a rebase of this branch',
    ({ git, tip }) =>
      git('checkout', '-q', 'main').pipe(
        Effect.andThen(git('merge', '-q', '--squash', 'parent')),
        Effect.andThen(git('commit', '-qm', 'Squashed')),
        Effect.andThen(git('branch', '-qD', 'parent')),
        Effect.andThen(git('rebase', '-q', '--onto', 'main', tip, 'child')),
      ),
    { base: 'main', files: own, left: { name: 'parent', isMerged: false } },
  ],
  [
    'a merge',
    ({ git }) =>
      git('checkout', '-q', 'main').pipe(
        Effect.andThen(git('merge', '-q', '--no-ff', '-m', 'Merged', 'parent')),
        Effect.andThen(git('checkout', '-q', 'child')),
      ),
    { base: 'main', files: own, left: { name: 'parent', isMerged: true } },
  ],
];

it.effect.each(cases)('compares with the parent after %s', ([, happen, wanted]) =>
  Effect.gen(function* () {
    const repository = yield* prepare();
    const { read, tip } = repository;

    expect(namesOf(yield* read())).toEqual(both);
    expect(namesOf(yield* read({ name: 'parent' }))).toEqual(own);

    yield* happen(repository);
    const review = yield* read({ name: 'parent', commit: tip });

    expect({ base: review.base, files: namesOf(review), left: review.leftBase }).toEqual({
      left: undefined,
      ...wanted,
    });

    const { defaultBase, remembered } = review;
    const isChosen = wanted.base === 'parent';
    const kept = { defaultBase: 'main', remembered: { name: 'parent', commit: tip } };
    const settled = isChosen ? kept : {};

    expect({ defaultBase, remembered }).toEqual(settled);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('compares with the parent again once this branch is rebased on its new commits', () =>
  Effect.gen(function* () {
    const { git, commit, tip, read } = yield* prepare();

    yield* git('checkout', '-q', 'parent');
    yield* git('commit', '-q', '--amend', '-m', 'Amended');
    const newer = yield* commit('later.txt');
    yield* git('rebase', '-q', '--onto', 'parent', tip, 'child');
    const review = yield* read({ name: 'parent', commit: tip });

    expect(namesOf(review)).toEqual(own);
    expect(review.remembered).toEqual({ name: 'parent', commit: newer });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('takes the parent on the remote when that is closer', () =>
  Effect.gen(function* () {
    const { git, tip, read } = yield* prepare();

    yield* git('update-ref', 'refs/remotes/origin/parent', tip);
    yield* git('branch', '-qf', 'parent', 'main');

    expect((yield* read({ name: 'parent' })).remembered).toEqual({ name: 'parent', commit: tip });

    yield* git('branch', '-qD', 'parent');

    expect((yield* read({ name: 'parent' })).remembered).toEqual({ name: 'parent', commit: tip });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('compares with the parent when both merged the default branch', () =>
  Effect.gen(function* () {
    const { git, commit, tip, read } = yield* prepare();

    yield* git('checkout', '-q', 'main');
    yield* commit('second.txt');
    yield* git('checkout', '-q', 'parent');
    yield* git('merge', '-q', '--no-edit', 'main');
    yield* git('checkout', '-q', 'child');
    yield* git('merge', '-q', '--no-edit', 'main');
    const review = yield* read({ name: 'parent' });

    expect(review.remembered).toEqual({ name: 'parent', commit: tip });
    // What came from main shows too, but not what came from the parent.
    expect(namesOf(review)).toEqual(['child.txt', 'second.txt']);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('says that a parent was merged after it was rewritten', () =>
  Effect.gen(function* () {
    const { git, tip, read } = yield* prepare();

    yield* git('checkout', '-q', 'parent');
    yield* git('commit', '-q', '--amend', '-m', 'Amended');
    yield* git('rebase', '-q', '--onto', 'parent', tip, 'child');
    yield* git('checkout', '-q', 'main');
    yield* git('merge', '-q', '--no-ff', '-m', 'Merged', 'parent');
    yield* git('checkout', '-q', 'child');

    const { leftBase } = yield* read({ name: 'parent', commit: tip });

    expect(leftBase).toEqual({ name: 'parent', isMerged: true });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('says that a parent was merged while an old copy of it is left here', () =>
  Effect.gen(function* () {
    const { git, tip, read } = yield* prepare();

    yield* git('checkout', '-q', '--detach', 'parent');
    yield* git('commit', '-q', '--amend', '-m', 'Amended');
    yield* git('update-ref', 'refs/remotes/origin/parent', 'HEAD');
    yield* git('branch', '-qf', 'main', 'HEAD');
    yield* git('rebase', '-q', '--onto', 'main', tip, 'child');

    const { leftBase } = yield* read({ name: 'parent', commit: tip });

    expect(leftBase).toEqual({ name: 'parent', isMerged: true });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('finds the old commit of a parent that was amended before it was first chosen', () =>
  Effect.gen(function* () {
    const { git, commit, tip, read } = yield* prepare();

    yield* git('checkout', '-q', 'parent');
    yield* git('commit', '-q', '--amend', '-m', 'Amended');
    yield* git('checkout', '-q', 'child');

    const amended = yield* read({ name: 'parent' });

    expect(amended.remembered).toEqual({ name: 'parent', commit: tip });
    expect(namesOf(amended)).toEqual(own);

    // It gave its commits to this branch, so they belong to the review.
    yield* git('branch', '-qf', 'parent', 'main');
    expect(namesOf(yield* read({ name: 'parent' }))).toEqual(both);

    // Also when it keeps some of them.
    yield* git('checkout', '-q', 'child');
    yield* git('branch', '-qf', 'parent', 'child');
    yield* git('branch', '-qf', 'parent', tip);
    expect(namesOf(yield* read({ name: 'parent' }))).toEqual(own);
    yield* git('checkout', '-q', 'parent');
    yield* commit('later.txt');
    yield* git('checkout', '-q', 'child');
    expect(namesOf(yield* read({ name: 'parent' }))).toEqual(own);

    // Where both left the default branch is no commit of the other one.
    yield* git('checkout', '-qb', 'apart', 'main');
    yield* commit('apart.txt');
    yield* git('checkout', '-q', 'child');
    const { leftBase } = yield* read({ name: 'apart' });

    expect(leftBase).toEqual({ name: 'apart', isMerged: false });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('tells a local branch from one on a remote with the same name', () =>
  Effect.gen(function* () {
    const { git, commit, tip, read } = yield* prepare();
    const middle = yield* git('rev-parse', 'HEAD');

    yield* commit('later.txt');
    yield* git('branch', 'origin/odd', tip);
    yield* git('update-ref', 'refs/remotes/origin/odd', middle);

    const { remembered: local } = yield* read({ name: 'origin/odd' });
    const { remembered: remote } = yield* read({ name: 'odd' });

    expect([local?.commit, remote?.commit]).toEqual([tip, middle]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('starts over when another branch is checked out while the review loads', () =>
  Effect.gen(function* () {
    const { root, git } = yield* prepare();
    const asked: string[] = [];
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

    const leave = git('checkout', '-q', 'parent').pipe(
      Effect.scoped,
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
      Effect.orDie,
      Effect.as(undefined),
    );

    const review = yield* readReview(root, ({ branch }) => {
      asked.push(branch);

      return asked.length === 1 ? leave : Effect.undefined;
    });

    expect(asked).toEqual(['refs/heads/child', 'refs/heads/parent']);
    expect(review.place.branch).toBe('refs/heads/parent');
    expect(review.branch).toBe('parent');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('says that a branch without commits of its own is merged', () =>
  Effect.gen(function* () {
    const { git, read } = yield* prepare();

    yield* git('branch', 'empty', 'main');
    const review = yield* read({ name: 'empty' });

    expect(review).toMatchObject({ base: 'main', leftBase: { name: 'empty', isMerged: true } });
    expect(review.remembered).toBe(undefined);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('keeps lagotto.json from the default branch', () =>
  Effect.gen(function* () {
    const { files, root, git, commit, tip, read } = yield* prepare();

    yield* git('checkout', '-q', 'parent');
    yield* files.writeFileString(root + '/lagotto.json', '{ "hide": ["*"] }');
    yield* commit('more.txt');
    yield* git('rebase', '-q', '--onto', 'parent', tip, 'child');

    const review = yield* read({ name: 'parent' });

    expect(review.base).toBe('parent');
    expect(review.lagottoFile).toBe(undefined);
  }).pipe(Effect.provide(NodeServices.layer)),
);

const quiet: readonly (readonly [string, Step])[] = [
  [
    'gets new commits',
    ({ git, tip }) =>
      git('commit-tree', tip + '^{tree}', '-p', tip, '-m', 'Later').pipe(
        Effect.andThen((later) => git('update-ref', 'refs/heads/parent', later)),
      ),
  ],
  ['is rewritten', ({ git }) => git('update-ref', 'refs/heads/parent', 'main')],
  ['is deleted', ({ git }) => git('branch', '-qD', 'parent')],
];

it.effect.each(quiet)('gives no notice when the parent %s', ([, happen]) =>
  Effect.gen(function* () {
    const repository = yield* prepare();
    const review = yield* repository.read({ name: 'parent' });

    yield* happen(repository);

    expect(yield* review.findChanges).toEqual({ files: [], added: 0 });

    yield* repository.files.writeFileString(repository.root + '/child.txt', 'Edited\n');

    expect(yield* review.findChanges).toEqual({ files: [{ index: 0, differs: true }], added: 0 });
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('lists the branches to compare with, the newest first', () =>
  Effect.gen(function* () {
    const { files, root, git, tip, read } = yield* prepare();

    const older = root + '/.git/older';
    const tree = yield* git('rev-parse', 'main^{tree}');
    const person = 'Test <test@example.com> 1000000000 +0000';

    yield* files.writeFileString(
      older,
      `tree ${tree}\nauthor ${person}\ncommitter ${person}\n\nOlder\n`,
    );

    yield* git('branch', 'origin/odd', tip);
    yield* git('branch', 'older', yield* git('hash-object', '-t', 'commit', '-w', older));
    yield* git('update-ref', 'refs/remotes/origin/child', 'child');
    yield* git('update-ref', 'refs/remotes/origin/elsewhere', tip);
    yield* git('update-ref', 'refs/remotes/upstream/fork', tip);
    yield* git('update-ref', 'refs/remotes/origin/parent', tip);
    const { findBases } = yield* read({ name: 'parent' });
    const { others, ...first } = yield* findBases;

    expect(first).toEqual({
      parent: { name: 'parent', files: 1 },
      default: { name: 'main', files: 2 },
    });

    expect(others.toSorted()).toEqual(['elsewhere', 'older', 'origin/odd', 'upstream/fork']);
    expect(others.at(-1)).toBe('older');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('stays with the parent when a branch is picked that gives nothing to compare with', () =>
  Effect.gen(function* () {
    const { git, commit, tip, read } = yield* prepare();
    const before = { name: 'parent', commit: tip };

    yield* git('checkout', '-qb', 'apart', 'main');
    yield* commit('apart.txt');
    yield* git('checkout', '-q', 'child');

    const kept = yield* read({ name: 'apart', before });

    expect(kept).toMatchObject({ base: 'parent', remembered: before });
    expect(kept.leftBase).toEqual({ name: 'apart', isMerged: false });

    const off = { ...before, isOff: true };
    const usual = yield* read({ name: 'apart', before: off });

    expect(usual).toMatchObject({ base: 'main', remembered: off });

    // One that is merged is of no more use.
    yield* git('branch', '-qf', 'main', 'parent');
    expect((yield* read({ name: 'apart', before })).remembered).toBe(undefined);
  }).pipe(Effect.provide(NodeServices.layer)),
);
