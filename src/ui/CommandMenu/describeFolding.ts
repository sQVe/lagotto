import type { Folds } from '../../kit/FileTree/model.ts';
import { icons } from '../../kit/icons/icons.ts';
import { foldFilesNames, foldFoldersNames } from '../folding.ts';
import { CommandMenuMessage } from './messages.ts';
import { synonyms } from './synonyms.ts';

interface FoldRow {
  readonly label: string;
  readonly synonyms: string;
  readonly icon: string;
  readonly disabled: boolean;
  readonly message: typeof CommandMenuMessage.Type;
}

/** The commands that close and open all files or folders. */
export const describeFolding = ({
  fileFolds,
  folderFolds,
}: Readonly<Record<'fileFolds' | 'folderFolds', Folds>>): Record<
  'foldFiles' | 'foldFolders',
  readonly FoldRow[]
> => {
  const foldFiles = [
    {
      label: foldFilesNames.collapse,
      synonyms: synonyms.collapseFiles,
      icon: icons.collapse,
      disabled: !fileFolds.open,
      message: CommandMenuMessage.FoldedFiles({ closed: true }),
    },
    {
      label: foldFilesNames.expand,
      synonyms: synonyms.expandFiles,
      icon: icons.expand,
      disabled: !fileFolds.closed,
      message: CommandMenuMessage.FoldedFiles({ closed: false }),
    },
  ];

  const foldFolders = [
    {
      label: foldFoldersNames.collapse,
      synonyms: synonyms.collapseFolders,
      icon: icons.collapse,
      disabled: !folderFolds.open,
      message: CommandMenuMessage.FoldedFolders({ closed: true }),
    },
    {
      label: foldFoldersNames.expand,
      synonyms: synonyms.expandFolders,
      icon: icons.expand,
      disabled: !folderFolds.closed,
      message: CommandMenuMessage.FoldedFolders({ closed: false }),
    },
  ];

  return { foldFiles, foldFolders };
};
