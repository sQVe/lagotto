import { Effect, Schema, Struct } from 'effect';
import { Command } from 'effect/ui';
import { Html, HtmlCommand, HtmlSubscription } from 'effect/ui/html';

import { Bases } from '../../core/bases.ts';
import { Grouping, Layout } from '../../core/choices/choices.ts';
import { Folds } from '../../kit/FileTree/model.ts';
import { icons } from '../../kit/icons/icons.ts';
import { commandPalette } from '../../kit/overlays/commandPalette.ts';
import type { PaletteGroup } from '../../kit/overlays/commandPalette.ts';
import { plural } from '../../kit/plural.ts';
import {
  baseName,
  besideWidthName,
  commands,
  commentsName,
  copyBranchName,
  deleteCommentsName,
  hotkey,
  keysOf,
  onlyName,
  reviewCommentName,
} from '../commands.ts';
import { FileView, Shown } from '../DiffView/DiffView.ts';
import { clearNames } from '../queue.ts';
import { foundSettings } from '../settingsDialog/settingsDialog.ts';
import {
  describeDrawn,
  DrawnLayout,
  layouts,
  oneFileName,
  renderedName,
  whitespaceName,
  wrapName,
} from '../ViewMenu.ts';
import { listBases, whenRaised } from './basePicker.ts';
import { describeFolding } from './describeFolding.ts';
import { describeMoves } from './describeMoves.ts';
import { describeProject } from './describeProject.ts';
import { describeShowing } from './describeShowing.ts';
import { ChangedFile, listFiles, pathIn } from './filePicker.ts';
import { findCommands, findHotkeys, findInList, whenUsable } from './findCommands.ts';
import { CommandMenuMessage, Events } from './messages.ts';
import type { HotkeyCommand } from './messages.ts';
import { describeList, Submenu } from './submenus.ts';
import {
  groupingSynonyms,
  hotkeySynonyms,
  layoutSynonyms,
  settingSynonyms,
  synonyms,
  synonymsOfKind,
} from './synonyms.ts';

type Listed = PaletteGroup<typeof CommandMenuMessage.Type>['commands'][number];

interface List {
  readonly name: string;
  readonly commands: readonly (Listed & { readonly synonyms: string })[];
}

const nameFile = (file: { readonly path: string } | undefined) =>
  file?.path.slice(file.path.lastIndexOf('/') + 1) ?? '';

const describeSwitch = (isOn: boolean) => (isOn ? 'On' : 'Off');

/** Waits until the closing menu can no longer be seen. Its style sheet sets a shorter fade. */
const FadeOut = Command.make('FadeOut', { args: {}, mode: 'switch' }, () =>
  Effect.sleep('200 millis').pipe(Effect.as(CommandMenuMessage.FadedOut())),
);

const toBranches = CommandMenuMessage.PickedHotkey({ id: 'branches' });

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
    /** The files in the queue, in order. */
    waiting: Schema.Array(Schema.Int),
    /** The files that moving is about, when it is not the current one. */
    moving: Schema.Array(Schema.Int),
    /** How many files Clear the rest takes. */
    clearable: Schema.Int,
    /** How many files in Done nobody read. */
    returnable: Schema.Int,
    /** How many comments there are to delete. */
    deletable: Schema.Int,
    undo: Schema.String,
    redo: Schema.String,
    /** Whether something beside the diff moved it, which can be undone. */
    movedDiff: Schema.Boolean,
    /** Whether there are edits since an earlier load to show alone. */
    comparable: Schema.Boolean,
    files: Schema.Array(ChangedFile),
    order: Schema.Array(Schema.Int),
    listed: Schema.Array(Schema.Int),
    selected: Schema.Int,
    /** The file that the review shows alone. */
    alone: Schema.UndefinedOr(Schema.Int),
    /** The paths last found among the files that the review leaves alone. */
    unchanged: Schema.Array(Schema.String),
    /** What belongs to the current file. */
    related: Schema.Array(Schema.String),
    /** The files last jumped from, the newest first. */
    recent: Schema.Array(Schema.Int),
    /** The branch that the review compares with, if it is for what is checked out, and the others. */
    base: Schema.String,
    bases: Schema.UndefinedOr(Bases),
    basesProblem: Schema.UndefinedOr(Schema.String),
    /** How often something else than the menu asked for that list. */
    askedBases: Schema.Int,
    /** The version of the review that a search for files is about. */
    used: Schema.Int,
    /** Whether the reader can pick a folder, which a browser cannot. */
    picksFolders: Schema.Boolean,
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
    RequestedBases: (context) =>
      context.model.open && context.model.submenu === 'bases'
        ? context.set({ ...context.model, open: false }).run(FadeOut.make({}))
        : context
            .set({ open: true, drawn: true, submenu: 'bases', query: '' })
            .emit(Events.OpenedBases()),
    ClosedMenu: (context) => context.set({ ...context.model, open: false }).run(FadeOut.make({})),
    OpenedSubmenu: ({ model }, { submenu }) => ({ ...model, submenu, query: '' }),
    LeftSubmenu: ({ model }) => ({ ...model, submenu: undefined, query: '' }),
    TypedQuery: (context, { query }) => {
      const next = { ...context.model, query };

      return next.submenu === 'files' && query.trim() !== ''
        ? context.set(next).emit(Events.TypedFile({ query: pathIn(query) }))
        : next;
    },
    // What was found was in the version before.
    ChangedReview: (context) => {
      const { open, submenu, query } = context.model;
      const isSeeking = open && submenu === 'files' && query.trim() !== '';

      return isSeeking
        ? context.set(context.model).emit(Events.TypedFile({ query: pathIn(query) }))
        : context.model;
    },
    PickedUnchanged: (context, picked) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedUnchanged(Struct.omit(picked, ['_tag']))),
    PickedBase: (context, { name }) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedBase({ name })),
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
    PickedFile: (context, picked) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedFile(Struct.omit(picked, ['_tag']))),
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
    PickedDeleteComments: (context) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedDeleteComments()),
    PickedBranch: (context) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedBranch()),
    PickedOpenProject: (context) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedOpenProject()),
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
    PickedReviewComment: (context) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedReviewComment()),
    PickedWidth: (context) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedWidth()),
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
    const { oneFile, filtering, viewed, selected, alone } = h.props;
    const moves = describeMoves(h.props);

    const pickKind = kinds.map((kind) => ({
      label: (kind.picked ? 'Stop filtering' : 'Filter') + ' by kind: ' + kind.name,
      synonyms: synonymsOfKind(kind.name),
      detail: String(kind.count),
      current: kind.picked,
      icon: icons.filter,
      message: CommandMenuMessage.PickedKind({ kind: kind.name }),
    }));

    const pickGrouping = (['folder', 'kind'] as const).map((value) => ({
      label: 'Group files by ' + value,
      synonyms: groupingSynonyms[value],
      current: grouping === value,
      icon: icons.group,
      message: CommandMenuMessage.PickedGrouping({ grouping: value }),
    }));

    const pickLayout = layouts.map(([value, name]) => ({
      label: 'Diff layout: ' + name,
      synonyms: layoutSynonyms[value],
      detail: value === 'automatic' && layout === value ? describeDrawn(drawn) : undefined,
      current: value === layout,
      icon: icons.columns,
      message: CommandMenuMessage.PickedLayout({ layout: value }),
    }));

    const goToFile = {
      label: commands.files.name + '…',
      synonyms: hotkeySynonyms.files,
      icon: icons.file,
      keys: keysOf(commands.files),
      opens: true,
      message: CommandMenuMessage.OpenedSubmenu({ submenu: 'files' }),
    };

    const compareWith = {
      label: baseName + '…',
      synonyms: synonyms.base,
      note: h.props.base,
      icon: icons.branch,
      opens: true,
      message: CommandMenuMessage.RequestedBases(),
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
      guarded: true,
      message: CommandMenuMessage.PickedViewed(),
    };

    const moveFile = {
      ...moves.review,
      keys: keysOf(commands.queue),
      disabled: !hasFile,
      message: CommandMenuMessage.PickedReview(),
    };

    const putOffFile = {
      label: moves.putOff.label,
      synonyms: hotkeySynonyms.putOff,
      icon: icons.off,
      keys: keysOf(commands.putOff),
      disabled: !hasFile || !moves.putOff.canPutOff,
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
      branches: runHotkey('branches', icons.branch, false),
      search: runHotkey('search', icons.search, false),
      filterFiles: runHotkey('filterFiles', icons.filter, false),
      nextChange: runHotkey('nextChange', icons.down),
      previousChange: runHotkey('previousChange', icons.up),
      nextFile: runHotkey('nextFile', icons.farDown),
      previousFile: runHotkey('previousFile', icons.farUp),
      nextPlace: runHotkey('nextPlace', icons.next),
      previousPlace: runHotkey('previousPlace', icons.back),
      center: runHotkey('center', icons.fold),
      halfDown: runHotkey('halfDown', icons.down),
      halfUp: runHotkey('halfUp', icons.up),
      start: runHotkey('start', icons.farUp),
      end: runHotkey('end', icons.farDown),
      viewedChange: { ...runHotkey('viewedChange', icons.lines), guarded: true },
      selectLines: runHotkey('selectLines', icons.lines),
      comment: runHotkey('comment', icons.comment),
      fileComment: runHotkey('fileComment', icons.comment),
      undo: { ...runHotkey('undo', icons.undo, !h.props.undo), note: h.props.undo },
      redo: { ...runHotkey('redo', icons.next, !h.props.redo), note: h.props.redo },
      editor: runHotkey('editor', icons.external, !hasFile || h.props.deleted),
      load: runHotkey('load', icons.reload, false),
      copy: runHotkey('copy', icons.copy, !h.props.copyable),
      copyPlace: runHotkey('copyPlace', icons.copy),
      copyComments: runHotkey('copyComments', icons.copy, h.props.deletable === 0),
      beside: runHotkey('beside', icons.columns, false),
      besideMenu: runHotkey('besideMenu', icons.columns, false),
      backInDiff: runHotkey('backInDiff', icons.back, !h.props.movedDiff),
      since: runHotkey('since', icons.diff, !h.props.comparable),
      names: runHotkey('names', icons.search),
      openBeside: runHotkey('openBeside', icons.columns),
      areaLeft: runHotkey('areaLeft', icons.back, false),
      areaRight: runHotkey('areaRight', icons.next, false),
      keyboard: runHotkey('keyboard', icons.keyboard, false),
    };

    const clearRest = {
      label: clearNames.clear,
      synonyms: synonyms.clear,
      note: plural(h.props.clearable, 'file'),
      icon: icons.toDone,
      disabled: h.props.clearable === 0,
      guarded: true,
      message: CommandMenuMessage.PickedClear(),
    };

    const putBack = {
      label: clearNames.putBack,
      synonyms: synonyms.putBack,
      note: plural(h.props.returnable, 'file'),
      icon: icons.undo,
      disabled: h.props.returnable === 0,
      message: CommandMenuMessage.PickedPutBack(),
    };

    const resizeDiff = {
      label: besideWidthName,
      synonyms: synonyms.besideWidth,
      icon: icons.columns,
      message: CommandMenuMessage.PickedWidth(),
    };

    const showComments = {
      label: commentsName,
      synonyms: synonyms.comments,
      icon: icons.comments,
      message: CommandMenuMessage.PickedComments(),
    };

    const commentOnReview = {
      label: reviewCommentName,
      synonyms: synonyms.reviewComment,
      icon: icons.comment,
      message: CommandMenuMessage.PickedReviewComment(),
    };

    const deleteComments = {
      label: deleteCommentsName,
      synonyms: synonyms.deleteComments,
      note: plural(h.props.deletable, 'comment'),
      icon: icons.trash,
      disabled: h.props.deletable === 0,
      guarded: true,
      deletes: true,
      message: CommandMenuMessage.PickedDeleteComments(),
    };

    const copyBranch = {
      label: copyBranchName,
      synonyms: synonyms.copyBranch,
      icon: icons.copy,
      message: CommandMenuMessage.PickedBranch(),
    };

    const { openProject, projectSettings } = describeProject(h.props);
    const { foldFiles, foldFolders } = describeFolding(h.props);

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
      disabled: !hasFile || alone === selected,
      message: CommandMenuMessage.PickedOnly(),
    };

    const showing = hasFile ? describeShowing(h.props) : [];

    /** The lists behind the rows that the menu starts with. */
    const lists: Record<'file' | 'queue' | 'filter' | 'view', List> = {
      file: {
        name: 'Current file',
        commands: [
          markFile,
          hotkeyRows.fileComment,
          hotkeyRows.openBeside,
          hotkeyRows.editor,
          ...showing,
        ],
      },
      queue: {
        name: 'Review queue',
        commands: [moveFile, putOffFile, clearRest, putBack],
      },
      filter: {
        name: 'Filter and group files',
        commands: [showAll, showOnly, ...pickKind, ...pickGrouping, ...foldFolders],
      },
      view: {
        name: 'Diff view',
        commands: [
          compareWith,
          ...pickLayout,
          changeOneFile,
          changeWrap,
          changeWhitespace,
          changeRendered,
          changeSidebar,
          resizeDiff,
          ...foldFiles,
        ],
      },
    };

    const openList = (submenu: keyof typeof lists, icon: string) => ({
      label: lists[submenu].name + '…',
      synonyms: '',
      icon,
      opens: true,
      disabled: lists[submenu].commands.every(({ disabled }) => disabled === true),
      message: CommandMenuMessage.OpenedSubmenu({ submenu }),
    });

    const openLists = {
      file: {
        ...openList('file', icons.check),
        note: hasFile ? nameFile(h.props.files[selected]) : '',
        disabled: !hasFile,
      },
      queue: openList('queue', icons.review),
      filter: { ...openList('filter', icons.filter), note: filtering ? 'Filtered' : '' },
      view: openList('view', icons.columns),
    };

    /** The same rows every time, so that the hand learns where they are. */
    const start = [
      { name: 'Find', commands: [goToFile, hotkeyRows.search, showComments] },
      { name: 'Review', commands: [openLists.file, openLists.queue] },
      { name: 'View', commands: [openLists.filter, openLists.view] },
      { name: 'App', commands: [...whenUsable(openProject), openSettings, showHotkeys] },
    ];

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
        queue: moveFile,
        putOff: putOffFile,
      };

      return Struct.keys(commands).map((id) => rows[id]);
    };

    const isStart = model.submenu === undefined && model.query.trim() === '';

    const listGroups = () => {
      if (model.submenu === 'files') {
        return listFiles<typeof CommandMenuMessage.Type>(h.props, model.query, {
          changed: (index, lines) => CommandMenuMessage.PickedFile({ index, ...lines }),
          unchanged: (path, lines) => CommandMenuMessage.PickedUnchanged({ path, ...lines }),
        });
      }

      if (model.submenu === 'bases') {
        return listBases<typeof CommandMenuMessage.Type>(h.props, model.query, (name) =>
          CommandMenuMessage.PickedBase({ name }),
        );
      }

      if (isStart) {
        return start;
      }

      const idle = [showAll, showOnly, markFile, moveFile, putBack].filter(
        ({ disabled }) => disabled,
      );

      // Typing reaches every choice at once, so nobody has to know which list holds it.
      const listed = [
        ...whenUsable(showAll),
        goToFile,
        compareWith,
        ...whenUsable(showOnly),
        ...pickKind,
        ...pickGrouping,
        ...pickLayout,
        // Before the default, which has much the same name.
        ...showing,
        changeOneFile,
        changeWrap,
        changeWhitespace,
        changeRendered,
        changeSidebar,
        ...(hasFile ? [markFile, moveFile, putOffFile] : []),
        clearRest,
        ...whenUsable(putBack),
        ...foldFiles,
        ...foldFolders,
        ...whenUsable(openProject),
        openSettings,
        projectSettings,
        showHotkeys,
        ...openSetting,
        showComments,
        ...Object.values(hotkeyRows),
        commentOnReview,
        resizeDiff,
        deleteComments,
        copyBranch,
        ...Object.values(openLists),
        // Dimmed. Without them, their words would find a command that does the opposite.
        ...idle,
      ];

      if (model.submenu === undefined) {
        return [{ name: 'Actions', commands: findCommands(model.query, listed) }];
      }

      if (model.submenu === 'hotkeys') {
        return [{ name: 'Hotkeys', commands: findHotkeys(model.query, listHotkeys()) }];
      }

      const list: List = lists[model.submenu];
      const found = findInList(model.query, list.commands, listed);
      const isHere = found.every((row) => list.commands.includes(row));

      return [{ name: isHere ? list.name : 'Actions', commands: found }];
    };

    const back = model.submenu === undefined ? undefined : CommandMenuMessage.LeftSubmenu();
    const groups = model.drawn ? listGroups() : [];

    return commandPalette(h, {
      ...describeList(model.submenu, h.props),
      open: model.open,
      drawn: model.drawn,
      query: model.query,
      typed: (query) => CommandMenuMessage.TypedQuery({ query }),
      closed: CommandMenuMessage.ClosedMenu(),
      back,
      groups,
      inColumn: isStart,
    });
  },
  subscriptions: ({ model, props }) => {
    // Works in a dialog only when it is its own.
    const options = { whileModal: model.open };

    const rows = [
      ...hotkey(commands.menu, CommandMenuMessage.RequestedMenu(), options),
      ...hotkey(commands.files, CommandMenuMessage.RequestedFiles(), options),
      ...(model.open ? hotkey(commands.branches, toBranches, options) : []),
    ];

    return [
      HtmlSubscription.shortcuts(rows, { preventDefault: true }),
      ...whenRaised('askedBases', props.askedBases, CommandMenuMessage.RequestedBases()),
      ...whenRaised('used', props.used, CommandMenuMessage.ChangedReview()),
    ];
  },
});
