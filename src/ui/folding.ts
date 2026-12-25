import type { Folds } from '../kit/FileTree/model.ts';

export const foldFilesNames = { collapse: 'Collapse all files', expand: 'Expand all files' };

export const foldFoldersNames = {
  collapse: 'Collapse all folders',
  expand: 'Expand all folders',
};

export const describeFiles = ({
  listed,
  closed,
}: {
  readonly listed: readonly number[];
  readonly closed: readonly number[];
}): Folds => {
  const shut = new Set(closed);

  return {
    open: listed.some((index) => !shut.has(index)),
    closed: listed.some((index) => shut.has(index)),
  };
};
