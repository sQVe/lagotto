import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import { expect } from 'vitest';

import { runGit } from '../../../../tests/runGit.ts';
import { readReview } from '../git.ts';
import { listBranches } from '../worktrees/worktrees.ts';

process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

/** A branch `topic` on `dev`, which is on `main`, each with a file and a `lagotto.json` of its own. */
const prepare = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const root = yield* files.realPath(yield* files.makeTempDirectoryScoped());
  const git = (...args: string[]) => runGit(root, args);

  const commitOn = Effect.fnUntraced(function* (branch: string) {
    yield* files.writeFileString(root + '/' + branch + '.txt', branch + '\n');
    yield* files.writeFileString(root + '/lagotto.json', '{ "hide": ["' + branch + '.*"] }');
    yield* git('add', '.');
    yield* git('commit', '-qm', branch);
  });

  yield* git('init', '-q', '-b', 'main');
  yield* commitOn('main');
  yield* git('checkout', '-qb', 'dev');
  yield* commitOn('dev');
  yield* git('checkout', '-qb', 'topic');
  yield* commitOn('topic');

  const read = (named?: string) =>
    readReview(
      root,
      () => Effect.undefined,
      () => Effect.succeed(named),
    );

  return { root, git, read };
});

it.effect('compares with the branch that the reader named, and reads lagotto.json from it', () =>
  Effect.gen(function* () {
    const { root, git, read } = yield* prepare;
    const usual = yield* read();

    expect(usual).toMatchObject({ base: 'main', lagottoFile: { hide: ['main.*'] } });
    expect(usual).not.toHaveProperty('namedDefault');

    expect(yield* read('dev')).toMatchObject({
      base: 'dev',
      lagottoFile: { hide: ['dev.*'] },
      namedDefault: { name: 'dev', isFound: true },
    });

    // What everyone shares wins over a local branch, which is often behind.
    yield* git('update-ref', 'refs/remotes/origin/dev', 'dev');
    expect(yield* read('dev')).toMatchObject({ base: 'origin/dev' });
    // A branch on the remote cannot take the place of the one that the reader named.
    yield* git('update-ref', 'refs/remotes/origin/origin/dev', 'main');
    expect(yield* read('origin/dev')).toMatchObject({ base: 'origin/dev' });

    const known = { repository: root + '/.git', opened: new Set([root]) };
    yield* git('checkout', '-q', '-B', 'topic', 'dev');
    expect(yield* listBranches(known)).toMatchObject([{ name: 'topic', isAhead: true }]);
    expect(yield* listBranches(known, 'dev')).toMatchObject([{ name: 'topic', isAhead: false }]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect.each(['gone', 'de*', '--all', 'dev..main'])(
  'goes on with the usual branch when none is named %s, and says so',
  (name) =>
    Effect.gen(function* () {
      const { read } = yield* prepare;

      expect(yield* read(name)).toMatchObject({
        base: 'main',
        namedDefault: { name, isFound: false },
      });
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
