import type { Work, WorkState } from '../core/t3/work.ts';
import type { Status } from '../kit/controls/status.ts';

interface Branch {
  readonly repository: string;
  readonly folder: string;
  /** Nothing for a worktree without a branch. */
  readonly name: string | undefined;
}

/** The first one that applies counts when several threads work on a branch. */
const order: readonly WorkState[] = ['asks', 'works', 'idle'];

const looks: Record<WorkState, Status> = {
  asks: { kind: 'urgent', says: 'Needs you' },
  works: { kind: 'busy', says: 'Working' },
  idle: { kind: 'done', says: 'Idle' },
};

/** What T3 does on a branch, or nothing when it has no thread there. */
export const workOn = (
  work: readonly Work[],
  { repository, folder, name }: Branch,
): Status | undefined => {
  const own = work.filter(({ folder: place, elsewhere }) =>
    elsewhere === undefined
      ? place === folder
      : elsewhere.repository === repository && elsewhere.branch === name,
  );

  const [first] = own.toSorted(
    (one, other) => order.indexOf(one.state) - order.indexOf(other.state),
  );

  if (first === undefined) {
    return undefined;
  }

  const { kind, says } = looks[first.state];

  return { kind, says: first.elsewhere ? says + ' · ' + first.elsewhere.computer : says };
};
