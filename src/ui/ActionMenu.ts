import { Effect, Schema } from 'effect';
import { Command, UiSchema } from 'effect/ui';
import { Html, HtmlSubscription } from 'effect/ui/html';

import { patternFor, patternForEnding } from '../core/pathPatterns/pathPatterns.ts';
import { Folds } from '../kit/FileTree/model.ts';
import { latestCopy } from '../kit/latestCopy.ts';
import { contextMenu, OpenedMenu } from '../kit/overlays/contextMenu.ts';
import { plural } from '../kit/plural.ts';
import { commands, copyBranchName, hotkey, keysOf, onlyName } from './commands.ts';
import { FileView, Shown, ShownFile } from './DiffView/DiffView.ts';
import { viewActions, wholeActions } from './DiffView/gaps/gaps.ts';
import { selectionOf } from './DiffView/partMarks/selectionMenu.ts';
import { foldFilesNames, foldFoldersNames } from './folding.ts';
import { clearNames, moveNames, returnName } from './queue.ts';

type OpenedMenu = typeof OpenedMenu.Type;

interface Marked {
  readonly paths: readonly string[];
  readonly closed: readonly number[];
  readonly viewed: readonly number[];
  readonly deleted: readonly number[];
  /** The file that the review shows alone. */
  readonly alone: number | undefined;
  /** The files in the diff. */
  readonly listed: readonly number[];
  /** The files in Review, in order. */
  readonly waiting: readonly number[];
  /** The same, also those that a filter leaves out. */
  readonly queued: readonly number[];
  /** The files in Done that nobody read. */
  readonly unread: readonly number[];
  /** How many files Clear the rest would move. */
  readonly clearable: number;
  /** The files that the reader selected. */
  readonly selection: readonly number[];
  readonly shown: readonly (typeof Shown.Type)[];
  readonly views: readonly (typeof FileView.Type)[];
  /** How the area beside the diff shows its file. */
  readonly shownBeside: typeof ShownFile.Type | undefined;
  readonly folds: Folds;
  readonly folderFolds: Folds;
}

type Moving = Pick<Marked, 'waiting' | 'unread' | 'viewed' | 'selection'>;

const Events = UiSchema.TaggedEnum({
  OpenedMenu: {},
  ToggledFile: { index: Schema.Int },
  TurnedWhole: { index: Schema.Int },
  TurnedView: { index: Schema.Int },
  ToggledViewed: { index: Schema.Int },
  /** The same for the file beside the diff, which leave the diff as it is. */
  TurnedWholeBeside: { index: Schema.Int },
  TurnedViewBeside: { index: Schema.Int },
  ToggledViewedBeside: { index: Schema.Int },
  PickedOnly: { index: Schema.Int },
  OpenedBeside: { index: Schema.Int },
  /** Without a file, it is for the selected lines. */
  PickedEditor: { index: Schema.optionalKey(Schema.Int) },
  /** Without a file, it is about all that are selected. */
  ToggledReview: { index: Schema.optionalKey(Schema.Int) },
  PutOff: { index: Schema.optionalKey(Schema.Int) },
  PutBack: { files: Schema.Array(Schema.Int) },
  PickedClear: {},
  HidFiles: { pattern: Schema.String },
  FoldedFiles: { closed: Schema.Boolean },
  FoldedFolders: { closed: Schema.Boolean },
  CopiedSelection: {},
  /** Copies what is selected beside the diff. */
  CopiedBeside: {},
  CommentedBeside: {},
  MarkedSelection: {},
  CommentedSelection: {},
  ComparedSelection: {},
  NamedSelection: {},
  NamedBeside: {},
  StartedCopy: {},
  FailedCopy: {},
});

const fileEvents = new Map<string, (index: number) => typeof Events.Type>([
  ['fold', (index) => Events.ToggledFile({ index })],
  ['whole', (index) => Events.TurnedWhole({ index })],
  ['view', (index) => Events.TurnedView({ index })],
  ['viewed', (index) => Events.ToggledViewed({ index })],
  ['wholeBeside', (index) => Events.TurnedWholeBeside({ index })],
  ['viewBeside', (index) => Events.TurnedViewBeside({ index })],
  ['viewedBeside', (index) => Events.ToggledViewedBeside({ index })],
  ['review', (index) => Events.ToggledReview({ index })],
  ['putOff', (index) => Events.PutOff({ index })],
  ['only', (index) => Events.PickedOnly({ index })],
  ['beside', (index) => Events.OpenedBeside({ index })],
  ['editor', (index) => Events.PickedEditor({ index })],
  ['editorAtLines', () => Events.PickedEditor({})],
  ['comment', () => Events.CommentedSelection()],
  ['commentBeside', () => Events.CommentedBeside()],
  ['similar', () => Events.ComparedSelection()],
  ['names', () => Events.NamedSelection()],
  ['namesBeside', () => Events.NamedBeside()],
  ['lines', () => Events.MarkedSelection()],
  ['reviewAll', () => Events.ToggledReview({})],
  ['putOffAll', () => Events.PutOff({})],
]);

const listEvents = new Map<string, (marked: Marked) => typeof Events.Type>([
  ['emptyReview', ({ waiting }) => Events.PutBack({ files: waiting })],
  ['clear', () => Events.PickedClear()],
  ['putBackAll', ({ unread }) => Events.PutBack({ files: unread })],
]);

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

const emptyName = 'Remove all from Review';

const labels = {
  file: 'File',
  folder: 'Folder',
  heading: 'List',
  selection: 'Selection',
  aside: 'Selection',
  branch: 'Branch',
};

/** What a menu acts on: every selected file, when it opens on one of them, or else only the file. */
const subjects = (index: number, { selection }: Pick<Moving, 'selection'>) =>
  selection.length > 1 && selection.includes(index) ? selection : [index];

const moveManyActions = (files: readonly number[], { waiting, unread, viewed }: Moving) => {
  const isWaiting = files.filter((index) => waiting.includes(index)).length;
  const count = plural(files.length, 'file');
  const isEvery = isWaiting === files.length;
  const isDone = files.some((index) => unread.includes(index) || viewed.includes(index));
  const add = isEvery ? 'Remove ' + count + ' from Review' : 'Add ' + count + ' to Review';
  const canPutOff = isWaiting > 0 && isWaiting < waiting.length;
  const off = 'Put off ' + plural(isWaiting, 'file');

  return [
    { value: 'reviewAll', label: add, keys: keysOf(commands.review) },
    ...(canPutOff ? [{ value: 'putOffAll', label: off, keys: keysOf(commands.putOff) }] : []),
    ...(isDone ? [{ value: 'putBack', label: 'Put ' + count + ' back in Files' }] : []),
  ];
};

const moveActions = (index: number, moving: Moving) => {
  const { waiting, unread } = moving;
  const files = subjects(index, moving);

  if (files.length > 1) {
    return moveManyActions(files, moving);
  }

  const { review, putOff } = moveNames;
  const isWaiting = waiting.includes(index);
  const move = { value: 'review', label: review(isWaiting), keys: keysOf(commands.review) };
  const later = { value: 'putOff', label: putOff, keys: keysOf(commands.putOff) };

  if (unread.includes(index)) {
    return [move, { value: 'putBack', label: returnName }];
  }

  return isWaiting && waiting.at(-1) !== index ? [move, later] : [move];
};

const fileActions = (index: number, marked: Marked) => {
  const { paths, closed, viewed, deleted, alone, listed, shown, views, folds } = marked;
  const fold = { value: 'fold', label: closed.includes(index) ? 'Expand file' : 'Collapse file' };
  const mark = viewed.includes(index) ? 'Mark as not viewed' : 'Mark as viewed';
  const now = shown[index];
  const whole = now ? [{ value: 'whole', label: wholeActions[now] }] : [];
  const drawn = views[index];
  const view = drawn ? [{ value: 'view', label: viewActions[drawn] }] : [];
  const ending = patternForEnding(paths[index] ?? '');

  return [
    { value: 'beside', label: commands.openBeside.name },
    {
      // Without its key, because a letter goes to a row of an open menu.
      value: 'editor',
      label: commands.editor.name,
      disabled: deleted.includes(index),
    },
    { value: 'path', label: 'Copy path', apart: true },
    { value: 'name', label: 'Copy file name' },
    { value: 'viewed', label: mark, keys: keysOf(commands.viewed), apart: true },
    ...moveActions(index, marked),
    ...(listed.includes(index) ? [fold, ...whole, ...view] : []),
    { value: 'collapseAll', label: foldFilesNames.collapse, disabled: !folds.open },
    { value: 'expandAll', label: foldFilesNames.expand, disabled: !folds.closed },
    { value: 'only', label: onlyName, disabled: alone === index, apart: true },
    { value: 'hide', label: 'Hide this file' },
    ...(ending === undefined ? [] : [{ value: 'hideAlike', label: `Hide ${ending} files` }]),
  ];
};

/** What the area can do with its file. The other actions are about the diff or its list of files. */
const fileBesideActions = (index: number, marked: Marked) => {
  const { deleted, viewed, queued, shownBeside: shows } = marked;
  const mark = viewed.includes(index) ? 'Mark as not viewed' : 'Mark as viewed';
  const now = shows?.index === index ? shows : undefined;

  // A filter can leave out the file that is open here. The hotkeys do nothing in the area.
  const moves = moveActions(index, { ...marked, waiting: queued }).map(({ value, label }) => ({
    value,
    label,
  }));

  return [
    { value: 'editor', label: commands.editor.name, disabled: deleted.includes(index) },
    { value: 'path', label: 'Copy path', apart: true },
    { value: 'name', label: 'Copy file name' },
    { value: 'viewedBeside', label: mark, apart: true },
    ...moves,
    ...(now?.shown ? [{ value: 'wholeBeside', label: wholeActions[now.shown] }] : []),
    ...(now?.view ? [{ value: 'viewBeside', label: viewActions[now.view] }] : []),
  ];
};

const foldActions = ({ folderFolds: { open, closed } }: Marked) => [
  { value: 'collapseFolders', label: foldFoldersNames.collapse, disabled: !open, apart: true },
  { value: 'expandFolders', label: foldFoldersNames.expand, disabled: !closed },
];

/** What the menu of a heading does with all files below it. A group in a list has nothing of its own. */
const headingActions = (path: string | undefined, marked: Marked) => {
  const { waiting, unread, clearable } = marked;

  const empty = { value: 'emptyReview', label: emptyName, disabled: waiting.length === 0 };
  const clear = { value: 'clear', label: clearNames.clear, disabled: clearable === 0 };
  const putBack = { value: 'putBackAll', label: clearNames.putBack, disabled: unread.length === 0 };

  const own = new Map([
    ['Review/', empty],
    ['Files/', clear],
    ['Done/', putBack],
  ]).get(path ?? '');

  return own ? [own, ...foldActions(marked)] : foldActions(marked);
};

const folderActions = (marked: Marked) => [
  ...foldActions(marked),
  { value: 'hide', label: 'Hide this folder', apart: true },
];

const copy = { value: 'selection', label: 'Copy', keys: keysOf(commands.copy) };

const names = { label: commands.names.name, keys: keysOf(commands.names) };

const selectionActions = (index: number) => {
  const editor = { value: 'editorAtLines', label: commands.editor.name, apart: true };
  const { marked: lines, commentable, named } = selectionOf(index);

  const label =
    lines === 'viewed' ? 'Mark selected lines as not viewed' : 'Mark selected lines as viewed';

  const mark = { value: 'lines', label, keys: keysOf(commands.viewedChange) };

  const comment = { value: 'comment', label: 'Comment', keys: keysOf(commands.comment) };

  const similar = {
    value: 'similar',
    label: commands.similar.name,
    keys: keysOf(commands.similar),
  };

  const onChanged = lines === 'none' ? [] : [mark, similar];

  const onName = named ? [{ value: 'names', ...names }] : [];

  return [copy, editor, ...onName, ...(commentable ? [comment] : []), ...onChanged];
};

/** The other actions are about the place of the reader in the diff. */
const asideActions = (index: number) => {
  const comment = { value: 'commentBeside', label: 'Comment' };

  const { commentable, named } = selectionOf(index);

  return [
    copy,
    ...(named ? [{ value: 'namesBeside', ...names }] : []),
    ...(commentable ? [comment] : []),
  ];
};

const actionsForFile = ({ index, aside }: OpenedMenu, marked: Marked) =>
  aside ? fileBesideActions(index, marked) : fileActions(index, marked);

const actionsFor = (menu: OpenedMenu | null, marked: Marked) => {
  if (menu?.kind === 'file') {
    return actionsForFile(menu, marked);
  }

  if (menu?.kind === 'folder') {
    return folderActions(marked);
  }

  if (menu?.kind === 'heading') {
    return headingActions(menu.path, marked);
  }

  if (menu?.kind === 'selection') {
    return selectionActions(menu.index);
  }

  if (menu?.kind === 'aside') {
    return asideActions(menu.index);
  }

  return menu ? [{ value: 'branch', label: copyBranchName }] : [];
};

const copiedFrom = (menu: OpenedMenu | null) =>
  menu?.kind === 'aside' ? Events.CopiedBeside() : Events.CopiedSelection();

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
    deleted: Schema.Array(Schema.Int),
    alone: Schema.UndefinedOr(Schema.Int),
    listed: Schema.Array(Schema.Int),
    /** The files in Review, in order. */
    waiting: Schema.Array(Schema.Int),
    queued: Schema.Array(Schema.Int),
    unread: Schema.Array(Schema.Int),
    clearable: Schema.Int,
    selection: Schema.Array(Schema.Int),
    shown: Schema.Array(Shown),
    views: Schema.Array(FileView),
    shownBeside: Schema.UndefinedOr(ShownFile),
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

      const aboutFile = fileEvents.get(action);
      const aboutList = listEvents.get(action);

      if (aboutFile) {
        return context.emit(aboutFile(index));
      }

      if (aboutList) {
        return context.emit(aboutList(context.props));
      }

      switch (action) {
        case 'collapseAll':
        case 'expandAll':
          return context.emit(Events.FoldedFiles({ closed: action === 'collapseAll' }));
        case 'collapseFolders':
        case 'expandFolders':
          return context.emit(Events.FoldedFolders({ closed: action === 'collapseFolders' }));
        case 'hide':
        case 'hideAlike':
          return context.emit(Events.HidFiles({ pattern: patternToHide(action, path) }));
        case 'putBack':
          return context.emit(Events.PutBack({ files: subjects(index, context.props) }));
        default:
          return context.emit(copiedFrom(context.model.menu));
      }
    },
    CopiedText: ({ model }) => model,
    FailedCopy: (context) => context.emit(Events.FailedCopy()),
    PressedCopy: (context) => context.set({ menu: null }).emit(copiedFrom(context.model.menu)),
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
