import { Effect } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import type { ReviewError } from '../review.ts';
import { execute } from './run.ts';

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

/** The names of the remotes that a repository fetches from. */
export const readRemotes = (
  repository: string,
): Effect.Effect<readonly string[], ReviewError, ChildProcessSpawner.ChildProcessSpawner> =>
  execute(repository, [
    '--git-dir=.',
    'config',
    '--null',
    '--get-regexp',
    String.raw`^remote\..*\.url$`,
  ]).pipe(
    Effect.map(({ output }) =>
      output
        .split('\0')
        .filter(Boolean)
        .map((entry) => nameRemote(entry.slice(entry.indexOf('\n') + 1))),
    ),
  );
