import type { ListedBranch, ListedBranches } from '../../core/review.ts';
import type { Work } from '../../core/t3/work.ts';
import { threadsOn } from './branchWork.ts';

type Listed = Pick<typeof ListedBranches.Type, 'branches'> & { readonly repository: string };

interface ActiveBranch {
  readonly repository: string;
  readonly branch: ListedBranch;
  /** What T3 calls the thread that was opened last. */
  readonly title: string;
  readonly isWorking: boolean;
}

/** T3 can have many idle threads that nobody settled. */
const mostListed = 8;

/** The branches that are here and have a thread in T3. The one that was opened last comes first. */
export const activeBranches = (
  work: readonly Work[],
  found: readonly Listed[],
): readonly ActiveBranch[] => {
  const active = found.flatMap(({ repository, branches }) =>
    branches.flatMap((branch) => {
      const { folder, isDetached } = branch;
      const name = isDetached ? undefined : branch.name;
      const threads = threadsOn(work, { repository, folder, name });
      const [last] = threads;
      const isWorking = threads.some(({ state }) => state === 'works');

      return last ? [{ last, repository, branch, title: last.title, isWorking }] : [];
    }),
  );

  return active.toSorted((one, other) => work.indexOf(one.last) - work.indexOf(other.last));
};

/** Leaves out idle ones when there are many. The others keep their place when an agent stops. */
export const mostActive = (branches: readonly ActiveBranch[]): readonly ActiveBranch[] => {
  const workingFirst = branches.toSorted(
    (one, other) => Number(other.isWorking) - Number(one.isWorking),
  );

  const kept = new Set(workingFirst.slice(0, mostListed));

  return branches.filter((one) => kept.has(one));
};
