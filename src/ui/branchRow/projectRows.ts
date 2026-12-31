import type { ListedBranch, Repository } from '../../core/review.ts';

type Project = typeof Repository.Type;

/** A project to go to. */
export interface ProjectRow {
  readonly project: Project;
  /** The review that Enter goes on with. Without one, it shows the branches. */
  readonly last: ListedBranch | undefined;
}

interface Place {
  /** The worktree on screen. */
  readonly folder: string;
  /** Those before it, the last one first. */
  readonly visited: readonly string[];
}

// Two that were never opened are both infinitely long ago, and their difference is not a number.
const seenAt = (branch: ListedBranch | undefined) => branch?.seen?.at ?? -Infinity;

/** The review that the reader last had open in a project, if its worktree is still there. */
const findLast = (branches: readonly ListedBranch[], { visited }: Place) => {
  const [recent] = visited.flatMap((folder) => branches.filter((one) => one.folder === folder));

  const [saved] = branches
    .filter(({ seen }) => seen !== undefined)
    .toSorted((one, other) => seenAt(other) - seenAt(one));

  return recent ?? saved;
};

/**
 * The projects in the order that the reader was last in them, the open one first. That one has no
 * review to go on with, because it is on screen.
 */
export const listProjects = (
  projects: readonly Project[],
  branchesOf: (project: Project) => readonly ListedBranch[],
  place: Place,
): readonly ProjectRow[] => {
  const orderOf = ({ last }: ProjectRow) => {
    const index = last === undefined ? -1 : place.visited.indexOf(last.folder);

    return index === -1 ? Infinity : index;
  };

  return projects
    .map((project) => ({
      project,
      last: project.current ? undefined : findLast(branchesOf(project), place),
    }))
    .toSorted((one, other) => seenAt(other.last) - seenAt(one.last) || 0)
    .toSorted((one, other) => orderOf(one) - orderOf(other) || 0)
    .toSorted((one, other) => Number(other.project.current) - Number(one.project.current));
};
