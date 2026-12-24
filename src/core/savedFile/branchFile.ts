import { hash } from 'node:crypto';

/** What a review belongs to. Worktrees of a repository share it when they are on the same branch. */
export interface Place {
  /** The Git folder. */
  readonly repository: string;
  /** The full name of the branch, or nothing without one. */
  readonly branch: string;
}

/** The name of the file that holds something about one branch. */
export const branchFile = ({ repository, branch }: Place): string =>
  hash('sha256', JSON.stringify([repository, branch]), 'hex') + '.json';
