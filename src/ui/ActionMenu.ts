import { Effect, Schema } from 'effect';
import { Command, UiSchema } from 'effect/ui';
import { Html, HtmlSubscription } from 'effect/ui/html';

import { patternFor, patternForEnding } from '../core/pathPatterns/pathPatterns.ts';
import { Folds } from '../kit/FileTree/FileTree.ts';
import { latestCopy } from '../kit/latestCopy.ts';
import { contextMenu, OpenedMenu } from '../kit/overlays/contextMenu.ts';
import { commands, hotkey, keysOf } from './commands.ts';
import { Shown } from './DiffView/DiffView.ts';
import { wholeActions } from './DiffView/gaps/gaps.ts';
import { foldFilesNames, foldFoldersNames } from './folding.ts';

type OpenedMenu = typeof OpenedMenu.Type;

interface Marked {
  readonly paths: readonly string[];
  readonly closed: readonly number[];
  readonly viewed: readonly number[];
  readonly shown: readonly (typeof Shown.Type)[];
  readonly folds: typeof Folds.Type;
  readonly folderFolds: typeof Folds.Type;
}

const Events = UiSchema.TaggedEnum({
  OpenedMenu: {},
  ToggledFile: { index: Schema.Int },
  TurnedWhole: { index: Schema.Int },
  ToggledViewed: { index: Schema.Int },
  HidFiles: { pattern: Schema.String },
  FoldedFiles: { closed: Schema.Boolean },
  FoldedFolders: { closed: Schema.Boolean },
  CopiedSelection: {},
  MarkedSelection: {},
  StartedCopy: {},
  FailedCopy: {},
});

export const ActionMenuMessage = UiSchema.TaggedEnum({
  OpenedMenu: { menu: OpenedMenu },
  ClosedMenu: {},
  PickedAction: { action: Schema.String },
  CopiedText: {},
  FailedCopy: {},
  PressedCopy: {},
});

export const CopyText = Command.make('CopyText', { args: { text: Schema.String } }, ({ text }) =>
  Effect.tryPromise(() => latestCopy(navigator.clipboard.writeText(text))).pipe(
    Effect.match({
      onSuccess: () => ActionMenuMessage.CopiedText(),
      onFailure: () => ActionMenuMessage.FailedCopy(),
    }),
  ),
);

/** What a selection says about itself: 0 without changed lines, 1 with some, 2 if all are viewed. */
const viewedLines = 2;

const labels = { file: 'File', folder: 'Folder', selection: 'Selection', branch: 'Branch' };

const fileActions = (index: number, { paths, closed, viewed, shown, folds }: Marked) => {
  const fold = closed.includes(index) ? 'Expand file' : 'Collapse file';
  const mark = viewed.includes(index) ? 'Mark as not viewed' : 'Mark as viewed';
  const now = shown[index];
  const ending = patternForEnding(paths[index] ?? '');

  return [
    { value: 'path', label: 'Copy path' },
    { value: 'name', label: 'Copy file name' },
    { value: 'viewed', label: mark, apart: true },
    { value: 'fold', label: fold },
    ...(now ? [{ value: 'whole', label: wholeActions[now] }] : []),
    { value: 'collapseAll', label: foldFilesNames.collapse, disabled: !folds.open },
    { value: 'expandAll', label: foldFilesNames.expand, disabled: !folds.closed },
    { value: 'hide', label: 'Hide this file', apart: true },
    ...(ending === undefined ? [] : [{ value: 'hideAlike', label: `Hide ${ending} files` }]),
  ];
};

const folderActions = ({ folderFolds: { open, closed } }: Marked) => [
  { value: 'collapseFolders', label: foldFoldersNames.collapse, disabled: !open },
  { value: 'expandFolders', label: foldFoldersNames.expand, disabled: !closed },
  { value: 'hide', label: 'Hide this folder', apart: true },
];

const actionsFor = (menu: OpenedMenu | null, marked: Marked) => {
  if (menu?.kind === 'file') {
    return fileActions(menu.index, marked);
  }

  if (menu?.kind === 'folder') {
    return folderActions(marked);
  }

  if (menu?.kind === 'selection') {
    const copy = { value: 'selection', label: 'Copy', keys: keysOf(commands.copy) };

    const label =
      menu.index === viewedLines
        ? 'Mark selected lines as not viewed'
        : 'Mark selected lines as viewed';

    const mark = { value: 'lines', label, keys: keysOf(commands.viewed), apart: true };

    return menu.index === 0 ? [copy] : [copy, mark];
  }

  return menu ? [{ value: 'branch', label: 'Copy branch name' }] : [];
};

const subjectOf = (menu: OpenedMenu | null, paths: readonly string[]) => {
  const index = menu?.index ?? -1;

  return { index, path: menu?.path ?? paths[index] ?? '' };
};

const patternToHide = (action: 'hide' | 'hideAlike', path: string) =>
  (action === 'hideAlike' ? patternForEnding(path) : undefined) ?? patternFor(path);

const copyable = ({ path, branch }: { path: string; branch: string }) =>
  new Map([
    ['path', path],
    ['name', path.slice(path.lastIndexOf('/') + 1)],
    ['branch', branch],
  ]);

export const ActionMenu = Html.component({
  name: 'ActionMenu',
  props: Schema.Struct({
    paths: Schema.Array(Schema.String),
    branch: Schema.String,
    closed: Schema.Array(Schema.Int),
    viewed: Schema.Array(Schema.Int),
    shown: Schema.Array(Shown),
    folds: Folds,
    folderFolds: Folds,
  }),
  model: Schema.Struct({ menu: Schema.NullOr(OpenedMenu) }),
  message: ActionMenuMessage,
  events: Events,
}).make({
  init: () => ({ menu: null }),
  update: {
    OpenedMenu: (context, { menu }) => context.set({ menu }).emit(Events.OpenedMenu()),
    ClosedMenu: () => ({ menu: null }),
    PickedAction: (context, { action }) => {
      const { index, path } = subjectOf(context.model.menu, context.props.paths);
      const copied = copyable({ path, branch: context.props.branch }).get(action);

      if (copied !== undefined) {
        return context.run(CopyText.make({ text: copied })).emit(Events.StartedCopy());
      }

      switch (action) {
        case 'fold':
          return context.emit(Events.ToggledFile({ index }));
        case 'whole':
          return context.emit(Events.TurnedWhole({ index }));
        case 'collapseAll':
        case 'expandAll':
          return context.emit(Events.FoldedFiles({ closed: action === 'collapseAll' }));
        case 'collapseFolders':
        case 'expandFolders':
          return context.emit(Events.FoldedFolders({ closed: action === 'collapseFolders' }));
        case 'viewed':
          return context.emit(Events.ToggledViewed({ index }));
        case 'hide':
        case 'hideAlike':
          return context.emit(Events.HidFiles({ pattern: patternToHide(action, path) }));
        case 'lines':
          return context.emit(Events.MarkedSelection());
        default:
          return context.emit(Events.CopiedSelection());
      }
    },
    CopiedText: ({ model }) => model,
    FailedCopy: (context) => context.emit(Events.FailedCopy()),
    PressedCopy: (context) => context.set({ menu: null }).emit(Events.CopiedSelection()),
  },
  view: (h, { menu }) => {
    const label = menu ? labels[menu.kind] : '';
    const actions = actionsFor(menu, h.props);

    return contextMenu(h, {
      label,
      menu,
      actions,
      opened: (opened) => ActionMenuMessage.OpenedMenu({ menu: opened }),
      closed: ActionMenuMessage.ClosedMenu(),
      picked: (action) => ActionMenuMessage.PickedAction({ action }),
    });
  },
  subscriptions: ({ model }) => {
    const rows = hotkey(commands.copy, ActionMenuMessage.PressedCopy(), { whileModal: true });

    return model.menu ? [HtmlSubscription.shortcuts(rows, { preventDefault: true })] : [];
  },
});
