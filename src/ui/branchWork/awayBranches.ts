import { Schema } from 'effect';

import type { ListedBranches } from '../../core/review.ts';
import { AwayBranch } from '../../core/t3/work.ts';
import type { Work } from '../../core/t3/work.ts';
import { workingFirst } from './branchWork.ts';

type Listed = Pick<typeof ListedBranches.Type, 'branches'> & { readonly repository: string };

/** The branch that the reader last wanted to have here, and why that did not work, if so. */
export const CheckingOut = Schema.Struct({
  ...AwayBranch.fields,
  /** Whether the reader went on with something else, and does not wait for it. */
  isLeft: Schema.Boolean,
  problem: Schema.UndefinedOr(Schema.String),
});

/** The branches that T3 works on elsewhere, without a worktree here. Each comes once. */
export const awayBranches = (
  work: readonly Work[],
  /** Only of these projects is it known what is here. */
  found: readonly Listed[],
): readonly AwayBranch[] => {
  const away = found.flatMap(({ repository, branches }) => {
    const named = branches.filter(({ isDetached }) => !isDetached);
    const here = new Set(named.map(({ name }) => name));

    return workingFirst(work).flatMap(({ elsewhere }) =>
      elsewhere?.repository === repository && !here.has(elsewhere.branch) ? [elsewhere] : [],
    );
  });

  // Threads on two computers can work on the same one. The list says what the first one does.
  return away
    .filter(
      (one, index) =>
        index ===
        away.findIndex(
          ({ repository, branch }) => repository === one.repository && branch === one.branch,
        ),
    )
    .map(({ repository, branch, remote }) => ({ repository, branch, remote }));
};
