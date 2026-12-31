import { Effect } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { ReviewError } from '../review.ts';
import { execute } from './run.ts';

interface Remote {
  /** What it is called in this repository, such as `origin`. */
  readonly name: string;
  readonly place: string;
}

interface PushedCommit {
  readonly remote: string;
  readonly branch: string;
  readonly commit: string;
}

/**
 * The name that a remote has on every computer, such as `github.com/sqve/lagotto`. One computer can
 * use SSH where another uses HTTPS.
 */
export const nameRemote = (address: string): string => {
  const plain = address.trim().toLowerCase();
  const isUrl = URL.canParse(plain) && plain.includes('://');
  const { hostname, pathname } = isUrl ? new URL(plain) : { hostname: '', pathname: '' };
  // The short form for SSH has a colon before the path, and never a port.
  const [, host = '', path = ''] = /^(?:[^@/]*@)?([^:/]+):(.*)$/u.exec(plain) ?? [];
  const parts = (isUrl ? pathname : path).split('/').filter(Boolean);

  return [isUrl ? hostname : host, ...parts].join('/').replace(/\.git$/u, '');
};

/** The remotes that a repository fetches from. Git only uses the first address of one. */
export const readRemotes = (
  repository: string,
): Effect.Effect<readonly Remote[], ReviewError, ChildProcessSpawner.ChildProcessSpawner> =>
  execute(repository, [
    '--git-dir=.',
    'config',
    '--null',
    '--get-regexp',
    String.raw`^remote\..*\.url$`,
  ]).pipe(
    // Git answers with 1 when there are none.
    Effect.filterOrFail(
      ({ code }) => code === 0 || code === 1,
      () => new ReviewError({ message: 'Git could not read the remotes.' }),
    ),
    Effect.map(({ output }) =>
      output
        .split('\0')
        .filter(Boolean)
        .map((entry) => {
          const [key = '', address = ''] = entry.split('\n');

          return { name: key.slice('remote.'.length, -'.url'.length), place: nameRemote(address) };
        })
        .filter(({ name }, index, all) => index === all.findIndex((one) => one.name === name)),
    ),
  );

/** Finds what a repository calls a remote, by the name that this has on every computer. */
export const findRemote = (
  repository: string,
  place: string,
): Effect.Effect<string | undefined, ReviewError, ChildProcessSpawner.ChildProcessSpawner> =>
  Effect.map(readRemotes(repository), (all) => all.find((one) => one.place === place)?.name);

/** A remote that does not answer must not keep the reader waiting. */
const longestAsk = '30 seconds';

/** Finds the commit that a branch has on a remote, or nothing without one. It writes nothing. */
export const findPushed = Effect.fn('findPushed')(function* (
  repository: string,
  remote: string,
  branch: string,
) {
  const ref = 'refs/heads/' + branch;

  const { code, output } = yield* execute(repository, [
    '--git-dir=.',
    'ls-remote',
    '--',
    remote,
    ref,
  ]).pipe(
    Effect.timeoutOrElse({
      duration: longestAsk,
      orElse: () => Effect.succeed({ code: 1, output: '' }),
    }),
  );

  if (code !== 0) {
    return yield* new ReviewError({
      message: 'Git cannot reach the remote ' + remote + '. Check the connection and your sign-in.',
    });
  }

  // Git takes the name for a pattern, which can find longer ones too.
  const line = output.split('\n').find((one) => one.endsWith('\t' + ref));

  return line?.split('\t')[0];
});

/** A large branch takes long on a slow network. */
const longestFetch = '5 minutes';

/** Gets a pushed commit of a branch, and says whether it is here. It changes no reference. */
export const fetchPushed = Effect.fn('fetchPushed')(function* (
  repository: string,
  { remote, branch, commit }: PushedCommit,
) {
  const { code } = yield* execute(repository, [
    '--git-dir=.',
    'fetch',
    '--quiet',
    '--no-tags',
    '--no-write-fetch-head',
    '--no-recurse-submodules',
    // Without these, the settings of a remote can move or delete branches here.
    '--refmap=',
    '--no-prune',
    '--',
    remote,
    'refs/heads/' + branch,
  ]).pipe(
    Effect.timeoutOrElse({
      duration: longestFetch,
      orElse: () => Effect.succeed({ code: 1 }),
    }),
  );

  // Another push can have replaced it meanwhile.
  const found = yield* execute(repository, ['--git-dir=.', 'cat-file', '-e', commit + '^{commit}']);

  return code === 0 && found.code === 0;
});

/** Notes what a branch has on a remote, which Git then compares with. */
export const trackPushed = (
  repository: string,
  { remote, branch, commit }: PushedCommit,
): Effect.Effect<unknown, ReviewError, ChildProcessSpawner.ChildProcessSpawner> =>
  // An older branch can be in its way, which the next prune settles.
  execute(repository, [
    '--git-dir=.',
    'update-ref',
    // It can lead to a branch here.
    '--no-deref',
    'refs/remotes/' + remote + '/' + branch,
    commit,
  ]);
