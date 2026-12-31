import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem, Schedule } from 'effect';
import { expect } from 'vitest';

import { createFixture } from '../../scripts/fixture.ts';
import { host } from '../../src/app/host.ts';
import { makeFolders } from '../hosts/makeFolders.ts';
import { windowsOf } from '../hosts/windowsOf.ts';
import { runGit } from '../runGit.ts';

process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

const makeRepository = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const root = yield* files.realPath(yield* files.makeTempDirectoryScoped());

  yield* createFixture(root);

  return root;
});

/** Opens a window where the reader picks and drops these folders. */
const startWith = Effect.fnUntraced(function* (
  picked: string | undefined,
  dropped: readonly string[] = [],
) {
  const root = yield* makeRepository;

  const picker = {
    pick: Effect.succeed(picked),
    isDropped: (folder: string) => Effect.succeed(dropped.includes(folder)),
  };

  return windowsOf(yield* host(root, yield* makeFolders, false, picker));
});

it.live('opens another project from any folder in it, and lists it from then on', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const other = yield* makeRepository;

    yield* files.makeDirectory(other + '/deep/inside', { recursive: true });
    const inWindow = yield* startWith(other + '/deep/inside');

    yield* inWindow((client) =>
      Effect.gen(function* () {
        yield* client.readReview({});
        const folder = yield* client.findProject({});

        expect(folder).toBe(other);
        const { review } = yield* client.readReview({ folder: folder ?? '' });

        expect(review.folder).toBe(other);

        const { repositories } = yield* client.readChoices();

        expect(repositories.find(({ current }) => current)?.folder).toBe(other + '/.git');
        const { branches } = yield* client.findBranches({});

        expect(branches.map((branch) => branch.folder)).toEqual([other]);
      }),
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('opens a worktree beside a bare Git folder, the one opened last if there is any', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const other = yield* makeRepository;
    const project = yield* files.realPath(yield* files.makeTempDirectoryScoped());

    yield* runGit(project, ['clone', '--quiet', '--bare', other, '.bare']);
    yield* files.writeFileString(project + '/.git', 'gitdir: .bare\n');
    yield* runGit(project, ['worktree', 'add', '--quiet', '-b', 'one', 'one']);
    yield* runGit(project, ['worktree', 'add', '--quiet', '-b', 'two', 'two']);

    const inWindow = yield* startWith(project);

    yield* inWindow((client) =>
      Effect.gen(function* () {
        yield* client.readReview({});
        const worktrees = [project + '/one', project + '/two'];
        const first = (yield* client.findProject({})) ?? '';

        expect(worktrees).toContain(first);
        yield* client.readReview({ folder: first });
        yield* client.findBranches({});
        const second = worktrees.find((folder) => folder !== first) ?? '';

        yield* client.readReview({ folder: second });

        // The visit is saved while the page goes on.
        yield* client.findProject({}).pipe(
          Effect.repeat({
            until: (folder) => folder === second,
            schedule: Schedule.spaced('50 millis'),
          }),
        );
      }),
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('says why a folder does not open, and opens none that the reader did not point at', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const parent = yield* files.makeTempDirectoryScoped();
    const notes = parent + '/notes';

    yield* files.makeDirectory(notes);
    yield* files.writeFileString(parent + '/file', '');

    yield* files.makeDirectory(parent + '/empty');
    yield* runGit(parent + '/empty', ['init', '--quiet']);
    const inWindow = yield* startWith(undefined, [notes, parent + '/file', parent + '/empty']);

    yield* inWindow((client) =>
      Effect.gen(function* () {
        const messageFor = (dropped: string) =>
          client.findProject({ dropped }).pipe(
            Effect.flip,
            Effect.map(({ message }) => message),
          );

        expect(yield* messageFor(notes)).toBe(
          'Could not open notes. This path is not a Git repository.',
        );

        expect(yield* messageFor(parent + '/file')).toBe(
          'Could not open file. It is not a folder.',
        );

        expect(yield* messageFor(parent + '/empty')).toBe(
          'Could not open empty. It has no commits yet.',
        );

        expect(yield* messageFor(parent)).toBe('Lagotto cannot open a folder here.');
        expect(yield* client.findProject({})).toBeNull();
      }),
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('never opens a folder as a project of T3 that T3 did not give', () =>
  Effect.gen(function* () {
    const other = yield* makeRepository;
    const inWindow = yield* startWith(undefined);

    yield* inWindow((client) =>
      Effect.gen(function* () {
        const failure = yield* client.findProject({ inT3: other }).pipe(Effect.flip);

        expect(failure.message).toBe('T3 does not have this project any more.');
        const { repositories } = yield* client.readChoices();

        expect(repositories.map(({ folder }) => folder)).not.toContain(other + '/.git');
      }),
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
