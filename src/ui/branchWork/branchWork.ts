import type { Work, WorkState } from '../../core/t3/work.ts';
import type { Status } from '../../kit/controls/status.ts';

interface Branch {
  readonly repository: string;
  readonly folder: string;
  /** Nothing for a worktree without a branch. */
  readonly name: string | undefined;
}

/** One that works says more than the others on the same branch. */
export const workingFirst = (work: readonly Work[]): readonly Work[] =>
  work.toSorted((one, other) => Number(other.state === 'works') - Number(one.state === 'works'));

const looks: Record<WorkState, Status> = {
  works: { kind: 'busy', says: 'Working' },
  idle: { kind: 'done', says: 'Idle' },
};

const threadsOn = (work: readonly Work[], { repository, folder, name }: Branch) =>
  workingFirst(work).filter(({ folder: place, elsewhere }) =>
    elsewhere === undefined
      ? place === folder
      : elsewhere.repository === repository && elsewhere.branch === name,
  );

/** Where else a branch is worked on, when nobody works on it here. */
export const awayOn = (work: readonly Work[], branch: Branch): Work['elsewhere'] => {
  const threads = threadsOn(work, branch);

  return threads.every(({ elsewhere }) => elsewhere !== undefined)
    ? threads[0]?.elsewhere
    : undefined;
};

/** What T3 does on a branch, or nothing when it has no thread there. */
export const workOn = (work: readonly Work[], branch: Branch): Status | undefined => {
  const [first] = threadsOn(work, branch);

  if (first === undefined) {
    return undefined;
  }

  const { kind, says } = looks[first.state];

  return { kind, says: first.elsewhere ? says + ' · ' + first.elsewhere.computer : says };
};
