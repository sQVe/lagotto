import { Effect, Schema } from 'effect';
import { Command, UiSchema } from 'effect/ui';
import { Html, HtmlSubscription } from 'effect/ui/html';

import { patternFor, patternForEnding } from '../core/pathPatterns/pathPatterns.ts';
import { Folds } from '../kit/FileTree/model.ts';
import { latestCopy } from '../kit/latestCopy.ts';
import { contextMenu, OpenedMenu } from '../kit/overlays/contextMenu.ts';
import type { ActionGroup } from '../kit/overlays/contextMenu.ts';
import { plural } from '../kit/plural.ts';
import {
  commands,
  copyBranchName,
  hotkey,
  keysOf,
  onlyName,
  projectSettingsName,
  removeProjectName,
} from './commands.ts';
import { FileView, Shown, ShownFile } from './DiffView/DiffView.ts';
import { viewActions, wholeActions } from './DiffView/gaps/gaps.ts';
import { selectionOf } from './DiffView/partMarks/selectionMenu.ts';
import { foldFoldersNames } from './folding.ts';
import { clearNames, describeMany, moveNames, returnName } from './queue.ts';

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
  /** The files in the queue, in order. */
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
  readonly folderFolds: Folds;
}

interface Copyable {
  readonly folder: string;
  readonly path: string;
  readonly branch: string;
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
  FoldedFolders: { closed: Schema.Boolean },
  CopiedSelection: {},
  PickedProjectSettings: { folder: Schema.String },
  PickedRemoveProject: { folder: Schema.String },
  /** Copies what is selected beside the diff. */
  CopiedBeside: {},
  CopiedPlace: {},
  CopiedPlaceBeside: {},
  CommentedBeside: {},
  MarkedSelection: {},
  CommentedFile: { index: Schema.Int },
  CommentedSelection: {},
  NamedSelection: {},
  NamedBeside: {},
  StartedCopy: {},
  FailedCopy: {},
});

const fileEvents = new Map<string, (index: number) => typeof Events.Type>([
  ['fileComment', (index) => Events.CommentedFile({ index })],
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
  ['copyPlace', () => Events.CopiedPlace()],
  ['copyPlaceBeside', () => Events.CopiedPlaceBeside()],
  ['comment', () => Events.CommentedSelection()],
  ['commentBeside', () => Events.CommentedBeside()],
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

const emptyName = 'Move all back to Files';

const labels = {
  gap: 'Hidden lines',
  file: 'File',
  foundFile: 'File',
  folder: 'Folder',
  heading: 'List',
  selection: 'Selection',
  aside: 'Selection',
  branch: 'Branch',
  project: 'Project',
};

/** What a menu acts on: every selected file, when it opens on one of them, or else only the file. */
const subjects = (index: number, { selection }: Pick<Moving, 'selection'>) =>
  selection.length > 1 && selection.includes(index) ? selection : [index];

const moveManyActions = (files: readonly number[], { waiting, unread, viewed }: Moving) => {
  const { review, putOff, canPutOff } = describeMany(files, waiting);
  const isDone = files.some((index) => unread.includes(index) || viewed.includes(index));
  const back = 'Put ' + plural(files.length, 'file') + ' back in Files';

  return [
    { value: 'reviewAll', label: review, keys: keysOf(commands.queue) },
    ...(canPutOff ? [{ value: 'putOffAll', label: putOff, keys: keysOf(commands.putOff) }] : []),
    ...(isDone ? [{ value: 'putBack', label: back }] : []),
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
  const move = { value: 'review', label: review(isWaiting), keys: keysOf(commands.queue) };
  const later = { value: 'putOff', label: putOff, keys: keysOf(commands.putOff) };

  if (unread.includes(index)) {
    return [move, { value: 'putBack', label: returnName }];
  }

  return isWaiting && waiting.at(-1) !== index ? [move, later] : [move];
};

const openGroup = 'Open';
const inEditor = { value: 'editor', label: commands.editor.name, short: 'In editor' };

const copyGroup = {
  name: 'Copy',
  actions: [
    { value: 'path', label: 'Copy path', short: 'Path' },
    { value: 'name', label: 'Copy file name', short: 'File name' },
  ],
};

/** Without actions there is no group, so its name does not stand alone. */
const displayGroup = (actions: ActionGroup['actions']) =>
  actions.length === 0 ? [] : [{ name: 'Display', actions }];

const filterGroup = (index: number, { paths, alone }: Marked) => {
  const ending = patternForEnding(paths[index] ?? '');
  const only = { value: 'only', label: onlyName, disabled: alone === index };

  const hideAlike =
    ending === undefined ? [] : [{ value: 'hideAlike', label: `Hide ${ending} files` }];

  return {
    name: 'Filter',
    actions: [only, { value: 'hide', label: 'Hide this file' }, ...hideAlike],
  };
};

const fileActions = (index: number, marked: Marked): readonly ActionGroup[] => {
  const { closed, viewed, deleted, listed, shown, views } = marked;
  const fold = { value: 'fold', label: closed.includes(index) ? 'Expand file' : 'Collapse file' };
  const mark = viewed.includes(index) ? 'Mark as not viewed' : 'Mark as viewed';
  const now = shown[index];
  const whole = now ? [{ value: 'whole', label: wholeActions[now] }] : [];
  const drawn = views[index];
  const view = drawn ? [{ value: 'view', label: viewActions[drawn] }] : [];

  const display = listed.includes(index) ? [fold, ...whole, ...view] : [];

  const beside = {
    value: 'beside',
    label: commands.openBeside.name,
    short: 'Beside diff',
    keys: keysOf(commands.openBeside),
  };

  const editor = {
    ...inEditor,
    keys: keysOf(commands.editor),
    disabled: deleted.includes(index),
  };

  return [
    { name: openGroup, actions: [beside, editor] },
    copyGroup,
    {
      name: 'Review',
      actions: [
        { value: 'viewed', label: mark, keys: keysOf(commands.viewed) },
        {
          value: 'fileComment',
          label: commands.fileComment.name,
          keys: keysOf(commands.fileComment),
        },
        ...moveActions(index, marked),
      ],
    },
    ...displayGroup(display),
    filterGroup(index, marked),
  ];
};

/** What the area can do with its file. The other actions are about the diff or its list of files. */
const fileBesideActions = (index: number, marked: Marked): readonly ActionGroup[] => {
  const { deleted, viewed, queued, shownBeside: shows } = marked;
  const mark = viewed.includes(index) ? 'Mark as not viewed' : 'Mark as viewed';
  const now = shows?.index === index ? shows : undefined;

  // A filter can leave out the file that is open here. The hotkeys do nothing in the area.
  const moves = moveActions(index, { ...marked, waiting: queued }).map(({ value, label }) => ({
    value,
    label,
  }));

  const whole = now?.shown ? [{ value: 'wholeBeside', label: wholeActions[now.shown] }] : [];
  const view = now?.view ? [{ value: 'viewBeside', label: viewActions[now.view] }] : [];

  return [
    { name: openGroup, actions: [{ ...inEditor, disabled: deleted.includes(index) }] },
    copyGroup,
    { name: 'Review', actions: [{ value: 'viewedBeside', label: mark }, ...moves] },
    ...displayGroup([...whole, ...view]),
  ];
};

/** The list of matches took the place of the file that the area showed last. */
const foundFileActions = (index: number, marked: Marked): readonly ActionGroup[] => [
  ...fileBesideActions(index, { ...marked, shownBeside: undefined }),
  filterGroup(index, marked),
];

const foldActions = ({ folderFolds: { open, closed } }: Marked) => ({
  actions: [
    { value: 'collapseFolders', label: foldFoldersNames.collapse, disabled: !open },
    { value: 'expandFolders', label: foldFoldersNames.expand, disabled: !closed },
  ],
});

/** What the menu of a heading does with all files below it. A group in a list has nothing of its own. */
const headingActions = (path: string | undefined, marked: Marked) => {
  const { waiting, unread, clearable } = marked;

  const empty = { value: 'emptyReview', label: emptyName, disabled: waiting.length === 0 };
  const clear = { value: 'clear', label: clearNames.clear, disabled: clearable === 0 };
  const putBack = { value: 'putBackAll', label: clearNames.putBack, disabled: unread.length === 0 };

  const own = new Map([
    ['Queue/', empty],
    ['Files/', clear],
    ['Done/', putBack],
  ]).get(path ?? '');

  return own ? [{ actions: [own] }, foldActions(marked)] : [foldActions(marked)];
};

const folderActions = (marked: Marked) => [
  foldActions(marked),
  { actions: [{ value: 'hide', label: 'Hide this folder' }] },
];

const copy = { value: 'selection', label: 'Copy', keys: keysOf(commands.copy) };

const place = { label: commands.copyPlace.name, keys: keysOf(commands.copyPlace) };

const names = { label: commands.names.name, keys: keysOf(commands.names) };

const selectionActions = (index: number) => {
  const editor = {
    value: 'editorAtLines',
    label: commands.editor.name,
    keys: keysOf(commands.editor),
  };

  const { marked: lines, commentable, named } = selectionOf(index);

  const label =
    lines === 'viewed' ? 'Mark selected lines as not viewed' : 'Mark selected lines as viewed';

  const mark = { value: 'lines', label, keys: keysOf(commands.viewedChange) };

  const comment = { value: 'comment', label: 'Comment', keys: keysOf(commands.comment) };

  const onChanged = lines === 'none' ? [] : [mark];

  const onName = named ? [{ value: 'names', ...names }] : [];

  return [
    { actions: [copy, { value: 'copyPlace', ...place }] },
    { actions: [editor, ...onName, ...(commentable ? [comment] : []), ...onChanged] },
  ];
};

/** The other actions are about the place of the reader in the diff. */
const asideActions = (index: number) => {
  const comment = { value: 'commentBeside', label: 'Comment' };

  const { commentable, named } = selectionOf(index);

  return [
    {
      actions: [
        copy,
        { value: 'copyPlaceBeside', ...place },
        ...(named ? [{ value: 'namesBeside', ...names }] : []),
        ...(commentable ? [comment] : []),
      ],
    },
  ];
};

const projectActions = [
  { actions: [{ value: 'projectSettings', label: projectSettingsName + '…' }] },
  { actions: [{ value: 'projectPath', label: 'Copy folder path' }] },
  { actions: [{ value: 'removeProject', label: removeProjectName }] },
];

const actionsForFile = ({ index, aside }: OpenedMenu, marked: Marked) =>
  aside ? fileBesideActions(index, marked) : fileActions(index, marked);

const actionsFor = (menu: OpenedMenu | null, marked: Marked): readonly ActionGroup[] => {
  if (!menu) {
    return [];
  }

  if (menu.kind === 'gap') {
    return [{ actions: [{ value: 'gap', label: 'Show ' + plural(menu.index, 'line') }] }];
  }

  if (menu.kind === 'file') {
    return actionsForFile(menu, marked);
  }

  if (menu.kind === 'foundFile') {
    return foundFileActions(menu.index, marked);
  }

  if (menu.kind === 'folder') {
    return folderActions(marked);
  }

  if (menu.kind === 'heading') {
    return headingActions(menu.path, marked);
  }

  if (menu.kind === 'selection') {
    return selectionActions(menu.index);
  }

  if (menu.kind === 'aside') {
    return asideActions(menu.index);
  }

  if (menu.kind === 'project') {
    return projectActions;
  }

  return [{ actions: [{ value: 'branch', label: copyBranchName }] }];
};

const copiedFrom = (menu: OpenedMenu | null) =>
  menu?.kind === 'aside' ? Events.CopiedBeside() : Events.CopiedSelection();

const subjectOf = (menu: OpenedMenu | null, paths: readonly string[]) => {
  const index = menu?.index ?? -1;

  return { index, path: menu?.path ?? paths[index] ?? '' };
};

const patternToHide = (action: 'hide' | 'hideAlike', path: string) =>
  (action === 'hideAlike' ? patternForEnding(path) : undefined) ?? patternFor(path);

/** Other programs do not start in the folder of the review, so they need the whole path. */
const copyable = ({ folder, path, branch }: Copyable) =>
  new Map([
    ['path', folder + '/' + path],
    ['name', path.slice(path.lastIndexOf('/') + 1)],
    ['branch', branch],
    // A project goes by its Git folder, which people know by the folder around it.
    ['projectPath', path.replace(/[/\\]\.(?:git|bare)$/u, '') || '/'],
  ]);

export const ActionMenu = Html.component({
  name: 'ActionMenu',
  props: Schema.Struct({
    /** The worktree that the paths start from. */
    folder: Schema.String,
    paths: Schema.Array(Schema.String),
    branch: Schema.String,
    closed: Schema.Array(Schema.Int),
    viewed: Schema.Array(Schema.Int),
    deleted: Schema.Array(Schema.Int),
    alone: Schema.UndefinedOr(Schema.Int),
    listed: Schema.Array(Schema.Int),
    /** The files in the queue, in order. */
    waiting: Schema.Array(Schema.Int),
    queued: Schema.Array(Schema.Int),
    unread: Schema.Array(Schema.Int),
    clearable: Schema.Int,
    selection: Schema.Array(Schema.Int),
    shown: Schema.Array(Shown),
    views: Schema.Array(FileView),
    shownBeside: Schema.UndefinedOr(ShownFile),
    folderFolds: Folds,
  }),
  model: Schema.Struct({
    menu: Schema.NullOr(OpenedMenu),
    activate: Schema.optionalKey(Schema.Boolean),
  }),
  message: ActionMenuMessage,
  events: Events,
}).make({
  init: () => ({ menu: null }),
  update: {
    OpenedMenu: (context, { menu }) => context.set({ menu }).emit(Events.OpenedMenu()),
    ClosedMenu: ({ model }) => (model.menu ? { menu: null } : model),
    PickedAction: (context, { action }) => {
      const { index, path } = subjectOf(context.model.menu, context.props.paths);
      const { folder, branch } = context.props;
      const copied = copyable({ folder, path, branch }).get(action);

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
        case 'gap':
          return { menu: null, activate: true };
        case 'collapseFolders':
        case 'expandFolders':
          return context.emit(Events.FoldedFolders({ closed: action === 'collapseFolders' }));
        case 'hide':
        case 'hideAlike':
          return context.emit(Events.HidFiles({ pattern: patternToHide(action, path) }));
        case 'projectSettings':
          return context.emit(Events.PickedProjectSettings({ folder: path }));
        case 'removeProject':
          return context.emit(Events.PickedRemoveProject({ folder: path }));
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
  view: (h, { menu, activate }) => {
    const label = menu ? labels[menu.kind] : '';
    const groups = actionsFor(menu, h.props);

    return contextMenu(h, {
      activate,
      label,
      menu,
      groups,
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
