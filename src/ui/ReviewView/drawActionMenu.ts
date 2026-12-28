import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';

import { ActionMenu } from '../ActionMenu.ts';
import { onlyShown } from '../fileSelection.ts';
import { clearable } from '../narrowing.ts';
import { returnable } from '../queue.ts';
import { ReviewMessage } from './definition.ts';
import type { Message, Ready } from './definition.ts';

/**
 * The window's one right-click menu, in the page or in the switcher. An open dialog makes everything
 * outside it inert.
 */
export const drawActionMenu = (
  h: Html.H<Message>,
  model: Ready,
): Readonly<Record<'inPage' | 'inSwitcher', View.Node<Message> | null>> => {
  const { review } = model;

  const menu = ActionMenu(h, {
    // An open menu is about a file by its number, which another version gives to another file.
    key: String(model.version),
    onEmit: {
      ToggledFile: ({ index }) => ReviewMessage.ToggledFile({ index }),
      TurnedWhole: ({ index }) => ReviewMessage.TurnedWhole({ index }),
      TurnedWholeBeside: ({ index }) => ReviewMessage.TurnedWholeBeside({ index }),
      TurnedView: ({ index }) => ReviewMessage.TurnedView({ index }),
      TurnedViewBeside: ({ index }) => ReviewMessage.TurnedViewBeside({ index }),
      ToggledViewed: ({ index }) => ReviewMessage.ToggledViewed({ index }),
      ToggledViewedBeside: ({ index }) => ReviewMessage.ToggledViewed({ index, aside: true }),
      PickedOnly: ({ index }) => ReviewMessage.PickedOnly({ index }),
      OpenedBeside: ({ index }) => ReviewMessage.OpenedBeside({ index }),
      PickedEditor: (picked) => ReviewMessage.PickedEditor(picked),
      ToggledReview: ({ _tag, ...about }) => ReviewMessage.ToggledReview(about),
      PutOff: ({ _tag, ...about }) => ReviewMessage.PutOff(about),
      PutBack: ({ files }) => ReviewMessage.MovedFiles({ files, to: 'files' }),
      PickedClear: () => ReviewMessage.PickedClear(),
      FoldedFolders: ({ closed }) => ReviewMessage.FoldedFolders({ closed }),
      HidFiles: ({ pattern }) => ReviewMessage.PickedChoices({ changes: { hideAlso: [pattern] } }),
      CopiedSelection: () => ReviewMessage.CopiedSelection(),
      CopiedBeside: () => ReviewMessage.CopiedBeside(),
      CopiedPlace: () => ReviewMessage.PressedCopyPlace(),
      CopiedPlaceBeside: () => ReviewMessage.PressedCopyPlaceBeside(),
      CommentedBeside: () => ReviewMessage.RequestedCommentBeside(),
      MarkedSelection: () => ReviewMessage.PickedLines(),
      NamedSelection: () => ReviewMessage.PressedName(),
      NamedBeside: () => ReviewMessage.PressedNameBeside(),
      CommentedFile: ({ index }) => ReviewMessage.RequestedFileComment({ index }),
      CommentedSelection: () => ReviewMessage.RequestedComment(),
      PickedProjectSettings: ({ folder }) =>
        ReviewMessage.RequestedSettings({ page: 'projects', project: folder }),
      PickedRemoveProject: ({ folder }) => ReviewMessage.PickedRemove({ project: folder }),
      OpenedMenu: () => ReviewMessage.CompletedNotice(),
      StartedCopy: () => ReviewMessage.CompletedNotice(),
      FailedCopy: () => ReviewMessage.FailedCopy(),
    },
    props: {
      folder: review.folder,
      paths: review.files.map(({ path }) => path),
      branch: review.branch,
      closed: model.closed,
      shown: model.shown,
      views: model.views,
      shownBeside: model.shownBeside,
      viewed: model.viewed,
      deleted: review.files.flatMap((one, index) => (one.status === 'D' ? [index] : [])),
      alone: onlyShown(model),
      listed: model.listed,
      waiting: model.waiting,
      queued: model.queue.map(({ index }) => index),
      unread: returnable(model),
      clearable: clearable(model).length,
      selection: model.selection,
      folderFolds: model.folders,
    },
    fallback: () => h.span('Menus unavailable'),
  });

  return model.switcher.open
    ? { inPage: null, inSwitcher: menu }
    : { inPage: menu, inSwitcher: null };
};
