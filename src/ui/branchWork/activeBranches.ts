import type { ListedBranch, ListedBranches } from '../../core/review.ts';
import type { AwayBranch, NewProject, Work } from '../../core/t3/work.ts';
import { awayBranches } from './awayBranches.ts';
import { threadsOn } from './branchWork.ts';

type Listed = Pick<typeof ListedBranches.Type, 'branches'> & { readonly repository: string };

interface Active {
  readonly repository: string;
  /** The thread whose state changed last. */
  readonly last: Work;
  /** What all its threads are called, the last one first. */
  readonly titles: readonly string[];
  readonly isWorking: boolean;
}

interface ActiveBranch extends Active {
  readonly branch: ListedBranch;
}

/** One that only other computers have. */
export interface ActiveAway extends Active {
  readonly away: AwayBranch;
}

/** T3 can have many idle threads that nobody settled, and the projects below must stay in sight. */
const mostListed = 3;

const describeThreads = (threads: readonly Work[]) => {
  const [last] = threads;
  const isWorking = threads.some(({ state }) => state === 'works');

  return last && { last, titles: threads.map(({ title }) => title), isWorking };
};

const lastChangedFirst = <A extends Active>(work: readonly Work[], active: readonly A[]) =>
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

  return lastChangedFirst(work, active);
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

  return lastChangedFirst(work, active);
};

/** The title that the words find, or that of the last thread. */
export const titleFor = (titles: readonly string[], words: readonly string[]): string | undefined =>
  titles.find((title) => words.some((word) => title.toLowerCase().includes(word))) ?? titles[0];

/** Leaves out idle ones when there are many. The others keep their place when an agent stops. */
export const mostActive = (
  work: readonly Work[],
  here: readonly ActiveBranch[],
  away: readonly ActiveAway[],
  newProjects: readonly NewProject[],
): {
  readonly here: readonly ActiveBranch[];
  readonly away: readonly ActiveAway[];
  readonly added: readonly NewProject[];
} => {
  const all = lastChangedFirst<Active>(work, [...here, ...away]);

  const added = newProjects
    .filter(({ threads }) => threads.length > 0)
    .map((project) => ({
      project,
      isWorking: project.threads.some(({ state }) => state === 'works'),
    }));

  const workFirst = [...all, ...added].toSorted(
    (one, other) => Number(other.isWorking) - Number(one.isWorking),
  );

  const kept = new Set<object>(workFirst.slice(0, mostListed));

  return {
    here: here.filter((one) => kept.has(one)),
    away: away.filter((one) => kept.has(one)),
    added: added.filter((one) => kept.has(one)).map(({ project }) => project),
  };
};
