import type { ListedBranch } from './review.ts';

const week = 604_800_000;

const isGone = ({ remote, isEdited }: ListedBranch) => remote === 'deleted' && !isEdited;
const hasChanges = ({ isAhead, isEdited }: ListedBranch) => isAhead !== false || isEdited;

/** Which of two worktrees at the same commit to list: the one that is pushed, or else the oldest. */
const preferCopy = (one: ListedBranch, other: ListedBranch) =>
  Number(other.remote === 'there') - Number(one.remote === 'there') || one.made - other.made;

/**
 * The branches that matter now: those that the reader opened, in the order of `opened`, and then
 * the newest.
 */
export const relevantBranches = (
  branches: readonly ListedBranch[],
  { opened, now }: { readonly opened: readonly string[]; readonly now: number },
): readonly ListedBranch[] => {
  const kept = branches.filter((branch) => hasChanges(branch) && !isGone(branch));

  const first = opened.flatMap((folder) => kept.filter((branch) => branch.folder === folder));
  const seen = new Set(first.flatMap(({ isEdited, commit }) => (isEdited ? [] : [commit])));

  const others = kept.filter(
    ({ folder, isDetached, changed }) =>
      !opened.includes(folder) && !isDetached && now - changed <= week,
  );

  const edited = others.filter(({ isEdited }) => isEdited);
  const unedited = others.filter(({ isEdited, commit }) => !isEdited && !seen.has(commit));

  const copies = Map.groupBy(unedited, ({ commit }) => commit);
  const single = Array.from(copies.values(), (same) => same.toSorted(preferCopy).slice(0, 1));

  const newest = [...edited, ...single.flat()].toSorted(
    (one, other) => other.changed - one.changed,
  );

  return [...first, ...newest];
};
