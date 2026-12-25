import { Effect, Schema, Struct } from 'effect';
import { Command, UiSchema } from 'effect/ui';
import { Html, HtmlCommand, HtmlSubscription } from 'effect/ui/html';

import { Grouping, Layout } from '../../core/choices/choices.ts';
import { Folds } from '../../kit/FileTree/model.ts';
import { icons } from '../../kit/icons/icons.ts';
import { commandPalette } from '../../kit/overlays/commandPalette.ts';
import { plural } from '../../kit/plural.ts';
import { commands, commentsName, hotkey, keysOf, onlyName } from '../commands.ts';
import { FileView, Shown } from '../DiffView/DiffView.ts';
import { viewActions, wholeActions } from '../DiffView/gaps/gaps.ts';
import { foldFilesNames, foldFoldersNames } from '../folding.ts';
import { clearNames, moveNames } from '../queue.ts';
import { foundSettings, Page, Setting } from '../settingsDialog/settingsDialog.ts';
import {
  describeDrawn,
  DrawnLayout,
  layouts,
  oneFileName,
  renderedName,
  whitespaceName,
  wrapName,
} from '../ViewMenu.ts';
import { listFiles } from './filePicker.ts';
import { findCommands } from './findCommands.ts';
import {
  groupingSynonyms,
  hotkeySynonyms,
  layoutSynonyms,
  settingSynonyms,
  synonyms,
  synonymsOfKind,
} from './synonyms.ts';

/** The commands that only have a hotkey, and no row before the reader types. */
const HotkeyCommand = Schema.Literals([
  'search',
  'nextChange',
  'previousChange',
  'nextFile',
  'previousFile',
  'viewedChange',
  'comment',
  'undoDelete',
  'editor',
  'load',
  'copy',
  'beside',
  'backInDiff',
  'similar',
  'openBeside',
  'areaLeft',
  'areaRight',
  'besideWidth',
]);

const whenUsable = <Row extends { readonly disabled: boolean }>(row: Row): readonly Row[] =>
  row.disabled ? [] : [row];

const describeSwitch = (isOn: boolean) => (isOn ? 'On' : 'Off');

const Submenu = Schema.Literals(['files', 'kind', 'grouping', 'layout', 'hotkeys']);

const describeList = (submenu: typeof Submenu.Type | undefined) => {
  const label = 'Commands';

  if (submenu === undefined) {
    return { label, searches: 'Search commands', nothing: 'No matching commands.' };
  }

  if (submenu === 'files') {
    const { name } = commands.files;

    return { label: name, searches: 'Search files', nothing: 'No matching files.' };
  }

  if (submenu === 'hotkeys') {
    return { label, searches: 'Search hotkeys', nothing: 'No matching hotkeys.' };
  }

  return { label, searches: 'Search choices', nothing: 'No matching choices.' };
};

const Events = UiSchema.TaggedEnum({
  PickedGrouping: { grouping: Grouping },
  PickedLayout: { layout: Layout },
  PickedOneFile: { on: Schema.Boolean },
  PickedWrap: { wrap: Schema.Boolean },
  PickedWhitespace: { hide: Schema.Boolean },
  PickedRendered: { rendered: Schema.Boolean },
  PickedKind: { kind: Schema.String },
  PickedAll: {},
  PickedOnly: {},
  PickedWhole: {},
  PickedView: {},
  PickedFile: { index: Schema.Int },
  /** Typed to find a file, also among those that the review leaves alone. */
  TypedFile: { query: Schema.String },
  PickedUnchanged: { path: Schema.String },
  PickedViewed: {},
  PickedReview: {},
  PickedPutOff: {},
  PickedClear: {},
  PickedUndo: {},
  PickedPutBack: {},
  PickedComments: {},
  PickedSidebar: {},
  PickedSettings: { page: Schema.optionalKey(Page), setting: Schema.optionalKey(Setting) },
  FoldedFiles: { closed: Schema.Boolean },
  FoldedFolders: { closed: Schema.Boolean },
  PickedHotkey: { id: HotkeyCommand },
});

const CommandMenuMessage = UiSchema.TaggedEnum({
  RequestedMenu: {},
  RequestedFiles: {},
  ClosedMenu: {},
  OpenedSubmenu: { submenu: Submenu },
  LeftSubmenu: {},
  TypedQuery: { query: Schema.String },
  PickedGrouping: { grouping: Grouping },
  PickedLayout: { layout: Layout },
  PickedOneFile: { on: Schema.Boolean },
  PickedWrap: { wrap: Schema.Boolean },
  PickedWhitespace: { hide: Schema.Boolean },
  PickedRendered: { rendered: Schema.Boolean },
  PickedKind: { kind: Schema.String },
  PickedAll: {},
  PickedOnly: {},
  PickedWhole: {},
  PickedView: {},
  PickedFile: { index: Schema.Int },
  PickedUnchanged: { path: Schema.String },
  PickedViewed: {},
  PickedReview: {},
  PickedPutOff: {},
  PickedClear: {},
  PickedUndo: {},
  PickedPutBack: {},
  PickedComments: {},
  PickedSidebar: {},
  PickedSettings: { page: Schema.optionalKey(Page), setting: Schema.optionalKey(Setting) },
  ReturnedFocus: {},
  FoldedFiles: { closed: Schema.Boolean },
  FoldedFolders: { closed: Schema.Boolean },
  PickedHotkey: { id: HotkeyCommand },
  FadedOut: {},
});

/** Waits until the closing menu can no longer be seen. Its style sheet sets a shorter fade. */
const FadeOut = Command.make('FadeOut', { args: {}, mode: 'switch' }, () =>
  Effect.sleep('200 millis').pipe(Effect.as(CommandMenuMessage.FadedOut())),
);

const describeMove = (isWaiting: boolean) =>
  isWaiting
    ? { label: moveNames.review(true), synonyms: synonyms.unreview, icon: icons.unreview }
    : { label: moveNames.review(false), synonyms: hotkeySynonyms.review, icon: icons.review };

/** What shows the current file in another way. */
const describeShowing = ({
  shown,
  view,
}: {
  readonly shown: typeof Shown.Type;
  readonly view: typeof FileView.Type;
}) => {
  const whole = shown && {
    label: wholeActions[shown],
    synonyms: synonyms.whole,
    icon: shown === 'whole' ? icons.fold : icons.unfold,
    message: CommandMenuMessage.PickedWhole(),
  };

  const other = view && {
    label: viewActions[view],
    synonyms: synonyms.view,
    icon: view === 'rendered' ? icons.code : icons.rendered,
    message: CommandMenuMessage.PickedView(),
  };

  return [whole, other].filter((row) => row !== null);
};

export const CommandMenu = Html.component({
  name: 'CommandMenu',
  props: Schema.Struct({
    grouping: Grouping,
    layout: Layout,
    drawn: DrawnLayout,
    oneFile: Schema.Boolean,
    wrap: Schema.Boolean,
    hideWhitespace: Schema.Boolean,
    rendered: Schema.Boolean,
    kinds: Schema.Array(
      Schema.Struct({ name: Schema.String, count: Schema.Int, picked: Schema.Boolean }),
    ),
    filtering: Schema.Boolean,
    /** Whether the current file is viewed, or nothing without one. */
    viewed: Schema.UndefinedOr(Schema.Boolean),
    /** How much of the current file the diff shows, and in which way. */
    shown: Shown,
    view: FileView,
    /** Whether the current file is deleted, so that no editor can open it. */
    deleted: Schema.Boolean,
    /** Whether something in the diff is selected. */
    copyable: Schema.Boolean,
    /** The files in Review, in order. */
    waiting: Schema.Array(Schema.Int),
    /** How many files Clear the rest takes, and whether it can be undone. */
    clearable: Schema.Int,
    undoable: Schema.Boolean,
    /** How many files in Done nobody read. */
    returnable: Schema.Int,
    /** Whether a deleted comment can come back. */
    restorable: Schema.Boolean,
    /** Whether something beside the diff moved it, which can be undone. */
    movedDiff: Schema.Boolean,
    files: Schema.Array(
      Schema.Struct({ path: Schema.String, from: Schema.optionalKey(Schema.String) }),
    ),
    order: Schema.Array(Schema.Int),
    listed: Schema.Array(Schema.Int),
    selected: Schema.Int,
    /** The file that the review shows alone. */
    alone: Schema.UndefinedOr(Schema.Int),
    /** The paths last found among the files that the review leaves alone. */
    unchanged: Schema.Array(Schema.String),
    /** The files last jumped from, the newest first. */
    recent: Schema.Array(Schema.Int),
    fileFolds: Folds,
    folderFolds: Folds,
  }),
  model: Schema.Struct({
    open: Schema.Boolean,
    /** Stays true while the closed menu fades out. */
    drawn: Schema.Boolean,
    submenu: Schema.UndefinedOr(Submenu),
    query: Schema.String,
  }),
  message: CommandMenuMessage,
  events: Events,
}).make({
  init: () => ({
    open: false,
    drawn: false,
    submenu: undefined,
    query: '',
  }),
  update: {
    RequestedMenu: (context) =>
      context.model.open && context.model.submenu !== 'files'
        ? context.set({ ...context.model, open: false }).run(FadeOut.make({}))
        : { open: true, drawn: true, submenu: undefined, query: '' },
    RequestedFiles: (context) =>
      context.model.open && context.model.submenu === 'files'
        ? context.set({ ...context.model, open: false }).run(FadeOut.make({}))
        : { open: true, drawn: true, submenu: 'files', query: '' },
    ClosedMenu: (context) => context.set({ ...context.model, open: false }).run(FadeOut.make({})),
    OpenedSubmenu: ({ model }, { submenu }) => ({ ...model, submenu, query: '' }),
    LeftSubmenu: ({ model }) => ({ ...model, submenu: undefined, query: '' }),
    TypedQuery: (context, { query }) => {
      const next = { ...context.model, query };

      return next.submenu === 'files' && query.trim() !== ''
        ? context.set(next).emit(Events.TypedFile({ query }))
        : next;
    },
    PickedUnchanged: (context, { path }) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedUnchanged({ path })),
    PickedGrouping: (context, { grouping }) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedGrouping({ grouping })),
    PickedLayout: (context, { layout }) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedLayout({ layout })),
    PickedOneFile: (context, { on }) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedOneFile({ on })),
    PickedWrap: (context, { wrap }) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedWrap({ wrap })),
    PickedWhitespace: (context, { hide }) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedWhitespace({ hide })),
    PickedRendered: (context, { rendered }) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedRendered({ rendered })),
    PickedKind: (context, { kind }) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedKind({ kind })),
    PickedAll: (context) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedAll()),
    PickedOnly: (context) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedOnly()),
    PickedWhole: (context) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedWhole()),
    PickedView: (context) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedView()),
    PickedFile: (context, { index }) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedFile({ index })),
    PickedViewed: (context) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedViewed()),
    PickedReview: (context) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedReview()),
    PickedPutOff: (context) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedPutOff()),
    PickedClear: (context) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedClear()),
    PickedUndo: (context) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedUndo()),
    PickedPutBack: (context) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedPutBack()),
    PickedComments: (context) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedComments()),
    FoldedFiles: (context, { closed }) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.FoldedFiles({ closed })),
    FoldedFolders: (context, { closed }) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.FoldedFolders({ closed })),
    PickedHotkey: (context, { id }) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedHotkey({ id })),
    // The closed dialog gives the focus back, which it can only do while the sidebar still shows.
    PickedSidebar: (context) =>
      context.set({ ...context.model, open: false }).run(
        FadeOut.make({}),
        HtmlCommand.waitForPaint(() => CommandMenuMessage.ReturnedFocus()),
      ),
    PickedSettings: (context, { _tag, ...asked }) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedSettings(asked)),
    ReturnedFocus: (context) => context.emit(Events.PickedSidebar()),
    FadedOut: ({ model }) => (model.open ? model : { ...model, drawn: false }),
  },
  view: (h, model) => {
    const { grouping, layout, drawn, wrap, hideWhitespace, rendered, kinds } = h.props;
    const { oneFile, filtering, viewed, waiting } = h.props;
    const { selected, alone, fileFolds, folderFolds } = h.props;
    const isWaiting = waiting.includes(selected);

    const picked = kinds.filter((kind) => kind.picked).map((kind) => kind.name);

    const submenus = [
      {
        id: 'kind' as const,
        name: 'Filter by kind',
        now: picked.join(', '),
        icon: icons.filter,
        choices: kinds.map((kind) => ({
          label: (kind.picked ? 'Stop filtering' : 'Filter') + ' by kind: ' + kind.name,
          short: kind.name,
          synonyms: synonymsOfKind(kind.name),
          detail: String(kind.count),
          current: kind.picked,
          message: CommandMenuMessage.PickedKind({ kind: kind.name }),
        })),
      },
      {
        id: 'grouping' as const,
        name: 'Group files by',
        now: grouping === 'folder' ? 'Folder' : 'Kind',
        icon: icons.group,
        choices: [
          {
            label: 'Group files by folder',
            short: 'Folder',
            synonyms: groupingSynonyms.folder,
            detail: undefined,
            current: grouping === 'folder',
            message: CommandMenuMessage.PickedGrouping({ grouping: 'folder' }),
          },
          {
            label: 'Group files by kind',
            short: 'Kind',
            synonyms: groupingSynonyms.kind,
            detail: undefined,
            current: grouping === 'kind',
            message: CommandMenuMessage.PickedGrouping({ grouping: 'kind' }),
          },
        ],
      },
      {
        id: 'layout' as const,
        name: 'Diff layout',
        now: layouts.find(([value]) => value === layout)?.[1] ?? '',
        icon: icons.columns,
        choices: layouts.map(([value, name]) => ({
          label: 'Diff layout: ' + name,
          short: name,
          synonyms: layoutSynonyms[value],
          detail: value === 'automatic' && layout === value ? describeDrawn(drawn) : undefined,
          current: value === layout,
          message: CommandMenuMessage.PickedLayout({ layout: value }),
        })),
      },
    ].filter(({ choices }) => choices.length > 0);

    const goToFile = {
      label: commands.files.name + '…',
      synonyms: hotkeySynonyms.files,
      icon: icons.file,
      keys: keysOf(commands.files),
      opens: true,
      message: CommandMenuMessage.OpenedSubmenu({ submenu: 'files' }),
    };

    const changeOneFile = {
      label: oneFileName,
      synonyms: synonyms.oneFile,
      note: describeSwitch(oneFile),
      icon: icons.oneFile,
      message: CommandMenuMessage.PickedOneFile({ on: !oneFile }),
    };

    const changeWrap = {
      label: wrapName,
      synonyms: synonyms.wrap,
      note: describeSwitch(wrap),
      icon: icons.wrap,
      message: CommandMenuMessage.PickedWrap({ wrap: !wrap }),
    };

    const changeWhitespace = {
      label: whitespaceName,
      synonyms: synonyms.whitespace,
      note: describeSwitch(hideWhitespace),
      icon: icons.space,
      message: CommandMenuMessage.PickedWhitespace({ hide: !hideWhitespace }),
    };

    const changeRendered = {
      label: renderedName,
      synonyms: synonyms.rendered,
      note: describeSwitch(rendered) + ', after reload',
      icon: icons.rendered,
      message: CommandMenuMessage.PickedRendered({ rendered: !rendered }),
    };

    const changeSidebar = {
      label: commands.sidebar.name,
      synonyms: hotkeySynonyms.sidebar,
      icon: icons.hideSidebar,
      keys: keysOf(commands.sidebar),
      message: CommandMenuMessage.PickedSidebar(),
    };

    const openSettings = {
      label: commands.settings.name,
      synonyms: hotkeySynonyms.settings,
      icon: icons.settings,
      keys: keysOf(commands.settings),
      message: CommandMenuMessage.PickedSettings({}),
    };

    const hasFile = viewed !== undefined;

    const markFile = {
      label: viewed === true ? 'Mark file as not viewed' : commands.viewed.name,
      synonyms: viewed === true ? synonyms.notViewed : hotkeySynonyms.viewed,
      icon: icons.check,
      keys: keysOf(commands.viewed),
      disabled: !hasFile,
      message: CommandMenuMessage.PickedViewed(),
    };

    const moveFile = {
      ...describeMove(isWaiting),
      keys: keysOf(commands.review),
      disabled: !hasFile,
      message: CommandMenuMessage.PickedReview(),
    };

    const putOffFile = {
      label: moveNames.putOff,
      synonyms: hotkeySynonyms.putOff,
      icon: icons.off,
      keys: keysOf(commands.putOff),
      disabled: !hasFile || !isWaiting || waiting.at(-1) === selected,
      message: CommandMenuMessage.PickedPutOff(),
    };

    const runHotkey = (id: typeof HotkeyCommand.Type, icon: string, disabled = !hasFile) => ({
      label: commands[id].name,
      synonyms: hotkeySynonyms[id],
      icon,
      keys: keysOf(commands[id]),
      disabled,
      message: CommandMenuMessage.PickedHotkey({ id }),
    });

    const hotkeyRows = {
      search: runHotkey('search', icons.search, false),
      nextChange: runHotkey('nextChange', icons.down),
      previousChange: runHotkey('previousChange', icons.up),
      nextFile: runHotkey('nextFile', icons.farDown),
      previousFile: runHotkey('previousFile', icons.farUp),
      viewedChange: runHotkey('viewedChange', icons.lines),
      comment: runHotkey('comment', icons.comment),
      undoDelete: runHotkey('undoDelete', icons.undo, !h.props.restorable),
      editor: runHotkey('editor', icons.external, !hasFile || h.props.deleted),
      load: runHotkey('load', icons.reload, false),
      copy: runHotkey('copy', icons.copy, !h.props.copyable),
      beside: runHotkey('beside', icons.columns, false),
      backInDiff: runHotkey('backInDiff', icons.back, !h.props.movedDiff),
      similar: runHotkey('similar', icons.lines),
      openBeside: runHotkey('openBeside', icons.columns),
      areaLeft: runHotkey('areaLeft', icons.back, false),
      areaRight: runHotkey('areaRight', icons.next, false),
      besideWidth: runHotkey('besideWidth', icons.columns, false),
    };

    const clearRest = {
      label: clearNames.clear,
      synonyms: synonyms.clear,
      note: plural(h.props.clearable, 'file'),
      icon: icons.toDone,
      disabled: h.props.clearable === 0,
      message: CommandMenuMessage.PickedClear(),
    };

    const undoClear = {
      label: clearNames.undo,
      synonyms: synonyms.undoClear,
      icon: icons.undo,
      disabled: !h.props.undoable,
      message: CommandMenuMessage.PickedUndo(),
    };

    const putBack = {
      label: clearNames.putBack,
      synonyms: synonyms.putBack,
      note: plural(h.props.returnable, 'file'),
      icon: icons.undo,
      disabled: h.props.returnable === 0,
      message: CommandMenuMessage.PickedPutBack(),
    };

    const showComments = {
      label: commentsName,
      synonyms: synonyms.comments,
      icon: icons.comments,
      message: CommandMenuMessage.PickedComments(),
    };

    const foldAll = [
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

    const openSetting = Struct.keys(foundSettings).map((setting) => ({
      label: foundSettings[setting].name,
      synonyms: settingSynonyms[setting],
      note: commands.settings.name,
      icon: icons.settings,
      message: CommandMenuMessage.PickedSettings({ page: foundSettings[setting].page, setting }),
    }));

    const showHotkeys = {
      label: 'Hotkeys…',
      synonyms: synonyms.hotkeys,
      icon: icons.keyboard,
      opens: true,
      message: CommandMenuMessage.OpenedSubmenu({ submenu: 'hotkeys' }),
    };

    const listHotkeys = () => {
      const rows = {
        ...hotkeyRows,
        menu: {
          label: commands.menu.name,
          synonyms: hotkeySynonyms.menu,
          icon: icons.search,
          keys: keysOf(commands.menu),
          message: CommandMenuMessage.LeftSubmenu(),
        },
        files: goToFile,
        sidebar: changeSidebar,
        settings: openSettings,
        viewed: markFile,
        review: moveFile,
        putOff: putOffFile,
      };

      return Struct.keys(commands).map((id) => rows[id]);
    };

    const listGroups = () => {
      if (model.submenu === 'files') {
        return listFiles<typeof CommandMenuMessage.Type>(h.props, model.query, {
          changed: (index) => CommandMenuMessage.PickedFile({ index }),
          unchanged: (path) => CommandMenuMessage.PickedUnchanged({ path }),
        });
      }

      if (model.submenu === 'hotkeys') {
        return [{ name: 'Hotkeys', commands: findCommands(model.query, listHotkeys()) }];
      }

      const inside = submenus.find(({ id }) => id === model.submenu);

      if (inside) {
        const { name, icon, choices } = inside;

        const listed = choices.map(({ short, synonyms: others, detail, current, message }) => ({
          label: short,
          synonyms: others,
          detail,
          current,
          icon,
          message,
        }));

        return [{ name, commands: findCommands(model.query, listed) }];
      }

      const showAll = {
        label: 'Show all files',
        synonyms: synonyms.showAll,
        icon: icons.filter,
        disabled: !filtering,
        message: CommandMenuMessage.PickedAll(),
      };

      const showOnly = {
        label: onlyName,
        synonyms: synonyms.showOnly,
        icon: icons.file,
        disabled: viewed === undefined || alone === selected,
        message: CommandMenuMessage.PickedOnly(),
      };

      const idle = [showAll, showOnly, markFile, moveFile, undoClear, putBack].filter(
        ({ disabled }) => disabled,
      );

      // Typing reaches every choice at once, so nobody has to know which list holds it.
      const isTyping = model.query.trim() !== '';

      const actions = !isTyping
        ? submenus.map(({ id, name, now, icon }) => ({
            label: name + '…',
            synonyms: '',
            note: now,
            icon,
            opens: true,
            message: CommandMenuMessage.OpenedSubmenu({ submenu: id }),
          }))
        : submenus.flatMap(({ icon, choices }) => choices.map((choice) => ({ ...choice, icon })));

      const listed = [
        ...whenUsable(showAll),
        goToFile,
        ...whenUsable(showOnly),
        ...actions,
        // Before the default, which has much the same name.
        ...(hasFile ? describeShowing(h.props) : []),
        changeOneFile,
        changeWrap,
        changeWhitespace,
        changeRendered,
        changeSidebar,
        ...(hasFile ? [markFile, moveFile, putOffFile] : []),
        clearRest,
        ...whenUsable(undoClear),
        ...whenUsable(putBack),
        ...foldAll,
        openSettings,
        showHotkeys,
        ...(isTyping ? openSetting : []),
        ...(isTyping ? [showComments, ...Object.values(hotkeyRows)] : []),
        // Dimmed. Without them, their words would find a command that does the opposite.
        ...(isTyping ? idle : []),
      ];

      return [{ name: 'Actions', commands: findCommands(model.query, listed) }];
    };

    const back = model.submenu === undefined ? undefined : CommandMenuMessage.LeftSubmenu();

    const groups = model.drawn ? listGroups() : [];

    return commandPalette(h, {
      ...describeList(model.submenu),
      open: model.open,
      drawn: model.drawn,
      query: model.query,
      typed: (query) => CommandMenuMessage.TypedQuery({ query }),
      closed: CommandMenuMessage.ClosedMenu(),
      back,
      groups,
    });
  },
  subscriptions: ({ model }) => {
    // Works in a dialog only when it is its own.
    const options = { whileModal: model.open };

    const rows = [
      ...hotkey(commands.menu, CommandMenuMessage.RequestedMenu(), options),
      ...hotkey(commands.files, CommandMenuMessage.RequestedFiles(), options),
    ];

    return [HtmlSubscription.shortcuts(rows, { preventDefault: true })];
  },
});
