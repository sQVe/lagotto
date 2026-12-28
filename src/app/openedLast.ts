import { Clock, Effect, Option, Struct } from 'effect';
import type { FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { rename } from '../core/choices/choices.ts';
import type { savedChoices } from '../core/choices/file.ts';
import { nameRepository } from '../core/choices/repositories.ts';
import { isStillIn, readName, readState } from '../core/git/worktrees/worktrees.ts';
import type { OpenedLast } from '../core/opened/last.ts';
import type { savedReviews } from '../core/openedReviews.ts';
import type { Openings } from './openings.ts';

type Visit = Effect.Success<ReturnType<typeof savedReviews>['read']>['latest'][number];

const mostListed = 8;
const atOnce = 16;

/** A folder can be on a disk that hangs, and must not hold up the others. */
const longestWait = '2 seconds';

const isThere = ({ folder, repository }: Visit) =>
  isStillIn(folder, repository).pipe(
    Effect.timeout(longestWait),
    Effect.orElseSucceed(() => false),
  );

/** The start page waits for the list, so many folders that hang must not add up. */
const longestSearch = 5000;

/** Finds the first ones that are there, without asking Git about every one of a long history. */
const findThere = Effect.fn('findThere')(function* (visited: readonly Visit[]) {
  const there: Visit[] = [];
  const end = (yield* Clock.currentTimeMillis) + longestSearch;

  for (let start = 0; start < visited.length && there.length < mostListed; start += atOnce) {
    if ((yield* Clock.currentTimeMillis) > end) {
      break;
    }

    const some = visited.slice(start, start + atOnce);

    there.push(...(yield* Effect.filter(some, isThere, { concurrency: 'unbounded' })));
  }

  return there.slice(0, mostListed);
});

const describe = Effect.fn('describe')(function* (
  visit: Visit,
  { home, names }: { home: string | undefined; names: Readonly<Record<string, string>> },
) {
  const { folder, repository, opened } = visit;

  // A large worktree can take long to compare, and is still there to open.
  const [{ name, branch }, state] = yield* Effect.all(
    [
      Effect.timeout(readName(folder), longestWait),
      Effect.option(Effect.timeout(readState(folder), longestWait)),
    ],
    { concurrency: 'unbounded' },
  );

  const isSame = Option.getOrElse(state, () => visit.state) === visit.state;

  const known = rename({ folder: repository, ...nameRepository(repository, home) }, names);

  return {
    folder,
    name,
    project: Struct.pick(known, ['name', 'path']),
    opened,
    isOutdated: branch === visit.branch && !isSame,
    ...(branch !== visit.branch && { isMoved: true as const }),
  };
});

/** Finds the worktrees that the reader opened last and lets the page ask for them. */
export const openedLast = ({
  opening,
  visits,
  choices,
  home,
}: {
  readonly opening: Pick<Openings, 'allow'>;
  readonly visits: Pick<ReturnType<typeof savedReviews>, 'read'>;
  readonly choices: Pick<ReturnType<typeof savedChoices>, 'names'>;
  readonly home: string | undefined;
}): Effect.Effect<
  typeof OpenedLast.Type,
  never,
  FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
> =>
  Effect.gen(function* () {
    const { latest } = yield* visits.read;
    const names = yield* choices.names;

    const visited = latest.filter(
      ({ folder }, index) => latest.findIndex((visit) => visit.folder === folder) === index,
    );

    const listed = yield* findThere(visited);

    listed.forEach(opening.allow);

    const reviews = yield* Effect.forEach(
      listed,
      (visit) =>
        describe(visit, { home, names }).pipe(
          Effect.map((review) => [review]),
          Effect.orElseSucceed(() => []),
        ),
      { concurrency: 'unbounded' },
    );

    return { reviews: reviews.flat(), now: yield* Clock.currentTimeMillis };
  });

/** The visits without those of a repository that the reader removed, to choose what opens. */
export const withoutRemoved = (
  visits: Pick<ReturnType<typeof savedReviews>, 'read'>,
  choices: Pick<ReturnType<typeof savedChoices>, 'removed'>,
): Pick<ReturnType<typeof savedReviews>, 'read'> => ({
  read: Effect.gen(function* () {
    const [read, removed] = yield* Effect.all([visits.read, choices.removed]);
    const latest = read.latest.filter(({ repository }) => !removed.includes(repository));

    return { ...read, latest };
  }),
});
