import type { Work, WorkState } from '../../core/t3/work.ts';
import type { Status } from '../../kit/controls/status.ts';

interface Branch {
  readonly repository: string;
  readonly folder: string;
  /** Nothing for a worktree without a branch. */
  readonly name: string | undefined;
}

/** The first one that applies counts when several threads work on a branch. */
const order: readonly WorkState[] = ['asks', 'works', 'idle'];

export const urgentFirst = (work: readonly Work[]): readonly Work[] =>
  work.toSorted((one, other) => order.indexOf(one.state) - order.indexOf(other.state));

const looks: Record<WorkState, Status> = {
  asks: { kind: 'urgent', says: 'Needs you' },
  works: { kind: 'busy', says: 'Working' },
  idle: { kind: 'done', says: 'Idle' },
};

const threadsOn = (work: readonly Work[], { repository, folder, name }: Branch) =>
  urgentFirst(work).filter(({ folder: place, elsewhere }) =>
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
