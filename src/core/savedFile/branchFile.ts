import { hash } from 'node:crypto';

/** What a review belongs to. Worktrees of a repository share it when they are on the same branch. */
export interface Place {
  /** The Git folder. */
  readonly repository: string;
  /** The full name of the branch, or nothing without one. */
  readonly branch: string;
  /** The branch that it is compared with, when that matters. */
  readonly against?: string;
}

/** The name of the file that holds something about one branch. */
export const branchFile = ({ repository, branch, against }: Place): string => {
  const parts = [repository, branch, ...(against === undefined ? [] : [against])];

  return hash('sha256', JSON.stringify(parts), 'hex') + '.json';
};
