import type { Work, WorkState } from '../../core/t3/work.ts';
import type { Status } from '../../kit/controls/status.ts';

interface Branch {
  readonly repository: string;
  readonly folder: string;
  /** Nothing for a worktree without a branch. */
  readonly name: string | undefined;
}

/** One that works says more than the others on the same branch. */
export const workingFirst = <A extends Pick<Work, 'state'>>(work: readonly A[]): readonly A[] =>
  work.toSorted((one, other) => Number(other.state === 'works') - Number(one.state === 'works'));

const looks: Record<WorkState, Status> = {
  works: { kind: 'busy', says: 'Working' },
  idle: { kind: 'done', says: 'Idle' },
};

/** What a thread does, and on which other computer. */
export const sayWork = (state: WorkState, computer: string | undefined): Status => {
  const { kind, says } = looks[state];

  return { kind, says: computer === undefined ? says : says + ' · ' + computer };
};

/** The threads on a branch, here or on another computer. */
export const threadsOn = (
  work: readonly Work[],
  { repository, folder, name }: Branch,
): readonly Work[] =>
  work.filter(({ folder: place, elsewhere }) =>
    elsewhere === undefined
      ? place === folder
      : elsewhere.repository === repository && elsewhere.branch === name,
  );

/** Where else a branch is worked on, when nobody works on it here. */
export const awayOn = (work: readonly Work[], branch: Branch): Work['elsewhere'] => {
  const threads = workingFirst(threadsOn(work, branch));

  return threads.every(({ elsewhere }) => elsewhere !== undefined)
    ? threads[0]?.elsewhere
    : undefined;
};

/** What T3 does on a branch, without where. */
export const stateOn = (work: readonly Work[], branch: Branch): Status | undefined => {
  const [first] = workingFirst(threadsOn(work, branch));

  return first && looks[first.state];
};

/** What T3 does on a branch and on which other computer, or nothing when it has no thread there. */
export const workOn = (work: readonly Work[], branch: Branch): Status | undefined => {
  const [first] = workingFirst(threadsOn(work, branch));

  return first && sayWork(first.state, first.elsewhere?.computer);
};
