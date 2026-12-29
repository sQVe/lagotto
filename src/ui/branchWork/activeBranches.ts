import type { ListedBranch, ListedBranches } from '../../core/review.ts';
import type { AwayBranch, Work } from '../../core/t3/work.ts';
import { awayBranches } from './awayBranches.ts';
import { threadsOn } from './branchWork.ts';

type Listed = Pick<typeof ListedBranches.Type, 'branches'> & { readonly repository: string };

interface Active {
  readonly repository: string;
  /** The thread whose state changed last. */
  readonly last: Work;
  readonly isWorking: boolean;
}

interface ActiveBranch extends Active {
  readonly branch: ListedBranch;
}

/** One that only other computers have. */
export interface ActiveAway extends Active {
  readonly away: AwayBranch;
}

/** T3 can have many idle threads that nobody settled. */
const mostListed = 8;

const describeThreads = (threads: readonly Work[]) => {
  const [last] = threads;
  const isWorking = threads.some(({ state }) => state === 'works');

  return last && { last, isWorking };
};

const lastOpenedFirst = <A extends Active>(work: readonly Work[], active: readonly A[]) =>
  active.toSorted((one, other) => work.indexOf(one.last) - work.indexOf(other.last));

/** The branches that are here and have a thread in T3. The one whose state changed last comes first. */
export const activeBranches = (
  work: readonly Work[],
  found: readonly Listed[],
): readonly ActiveBranch[] => {
  const active = found.flatMap(({ repository, branches }) =>
    branches.flatMap((branch) => {
      const { folder, isDetached } = branch;
      const name = isDetached ? undefined : branch.name;
      const about = describeThreads(threadsOn(work, { repository, folder, name }));

      return about ? [{ ...about, repository, branch }] : [];
    }),
  );

  return lastOpenedFirst(work, active);
};

/** The same for those that only other computers have. */
export const activeAway = (
  work: readonly Work[],
  found: readonly Listed[],
): readonly ActiveAway[] => {
  const active = awayBranches(work, found).flatMap((away) => {
    const { repository, branch: name } = away;
    const about = describeThreads(threadsOn(work, { repository, folder: '', name }));

    return about ? [{ ...about, repository, away }] : [];
  });

  return lastOpenedFirst(work, active);
};

/** Leaves out idle ones when there are many. The others keep their place when an agent stops. */
export const mostActive = (
  work: readonly Work[],
  here: readonly ActiveBranch[],
  away: readonly ActiveAway[],
): { readonly here: readonly ActiveBranch[]; readonly away: readonly ActiveAway[] } => {
  const all: readonly Active[] = lastOpenedFirst(work, [...here, ...away]);

  const workingFirst = all.toSorted(
    (one, other) => Number(other.isWorking) - Number(one.isWorking),
  );

  const kept = new Set(workingFirst.slice(0, mostListed));

  return { here: here.filter((one) => kept.has(one)), away: away.filter((one) => kept.has(one)) };
};
