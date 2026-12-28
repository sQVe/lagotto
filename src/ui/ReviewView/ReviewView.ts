import { Effect, Predicate, Stream, Struct } from 'effect';
import { Component, Mount, Subscription } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { HtmlSubscription } from 'effect/ui/html';

import type { Choices } from '../../core/choices/choices.ts';
import { commentedFile } from '../../core/review.ts';
import { button } from '../../kit/controls/button.ts';
import { ResizePanel } from '../../kit/controls/resizer.ts';
import { FileTree } from '../../kit/FileTree/FileTree.ts';
import { drawIcon } from '../../kit/icons/iconElement.ts';
import { icons } from '../../kit/icons/icons.ts';
import { menuFor } from '../../kit/overlays/contextMenu.ts';
import { tip, Tooltip } from '../../kit/overlays/Tooltip.ts';
import { ActionMenu } from '../ActionMenu.ts';
import { stepBehind } from '../beside/beside.ts';
import { CommandMenu } from '../CommandMenu/CommandMenu.ts';
import {
  commands,
  commandTip,
  hotkey,
  keysOf,
  reloadKey,
  twoLetters,
  searchSlash,
  undoLetter,
} from '../commands.ts';
import { DiffView } from '../DiffView/DiffView.ts';
import { silenceLetters } from '../DiffView/letterKeys.ts';
import { FileFilter } from '../FileFilter.ts';
import { onlyShown, shownFiles } from '../fileSelection.ts';
import { describeFiles } from '../folding.ts';
import { describeOutside } from '../hiding.ts';
import { keyboardPicture } from '../keyboardPicture.ts';
import { Logo } from '../Logo.ts';
import {
  clearable,
  countMatching,
  describeSearch,
  finishedIn,
  isPicking,
  pickableKinds,
} from '../narrowing.ts';
import { listActions, placeOf, returnable } from '../queue.ts';
import { lookNowAndThen } from '../reload/changeWatch.ts';
import { Connections } from '../reload/connections.ts';
import { settingsDialog } from '../settingsDialog/settingsDialog.ts';
import { sidebarButton } from '../sidebarButton.ts';
import { isUnread, nameReview, projectsOf, switcherDialog } from '../switcher.ts';
import { doneIn, isSelectedViewed } from '../viewed.ts';
import { ViewMenu } from '../ViewMenu.ts';
import { afterHotkey } from './afterHotkey.ts';
import { describeProblem } from './choicesProblem.ts';
import type { Message, Ready } from './definition.ts';
import { ReviewDefinition, ReviewMessage } from './definition.ts';
import { besideMark, drawBeside, commentsButton } from './drawBeside.ts';
import {
  drawAlerts,
  drawBase,
  drawEmpty,
  drawHeading,
  drawHiddenBelow,
  drawListState,
  drawLoad,
  drawNoMatches,
  drawOpening,
  drawOtherBase,
  drawPause,
  drawSelection,
  drawUndo,
  isNarrowed,
  offered,
  showAll,
  turnSidebar,
  outdatedFiles,
} from './drawing.ts';
import { findSince, hostLayer, ReadReview } from './host.ts';
import { searchIn } from './matches.ts';
import { nameIn, wentTo } from './names/answers.ts';
import { openingUpdates } from './opening.ts';
import { ReviewEditor } from './reviewEditor.ts';
import { drawStart } from './start/drawStart.ts';
import { besidingUpdates } from './updates/besiding.ts';
import { choosingUpdates } from './updates/choosing.ts';
import { choosingBaseUpdates } from './updates/choosingBase.ts';
import { commentingUpdates } from './updates/commenting.ts';
import { copyingUpdates, passingOf } from './updates/copying/copying.ts';
import { loadingUpdates } from './updates/loading.ts';
import { markingUpdates } from './updates/marking.ts';
import { namingUpdates, shownName } from './updates/naming.ts';
import { openingProjectUpdates } from './updates/openingProject.ts';
import { belongingIn, openingUnchangedUpdates, relatesOf } from './updates/openingUnchanged.ts';
import { searchingUpdates } from './updates/searching.ts';
import { searchingTextUpdates } from './updates/searchingText.ts';
import { selectingUpdates } from './updates/selecting.ts';
import { showingUpdates } from './updates/showing.ts';
import { sinceUpdates } from './updates/since.ts';
import { movedTogether, sortingUpdates } from './updates/sorting.ts';
import { steppingUpdates } from './updates/stepping/stepping.ts';
import { stoppingUpdates } from './updates/stopping.ts';
import { switchingUpdates } from './updates/switching/switching.ts';
import { drawSinceAlone, drawViews } from './versions/drawSince.ts';
import { placeOfReader } from './versions/newer.ts';
import { hasSince, isLoadedSince, startIn } from './versions/views.ts';

const resizePanel = ({ filesWidth }: typeof Choices.Type) => {
  const width = filesWidth === undefined ? {} : { width: filesWidth };

  return ResizePanel(width).pipe(
    Mount.map((change) =>
      'open' in change
        ? turnSidebar(change.open)
        : ReviewMessage.PickedChoices({ changes: { filesWidth: change.width } }),
    ),
  );
};

const reviewRoot = (
  h: Html.H<Message>,
  { beside, comments, version, choices, hasReviewEditor }: Ready,
) => {
  if (hasReviewEditor !== true) {
    return h.main;
  }

  const id = beside.open && beside.place.kind === 'comments' ? beside.place.editing : undefined;
  const text = comments.find((comment) => comment.id === id)?.text ?? '';

  return h.main.onMount(ReviewEditor({ id, text, version, saveKey: choices.commentKey }));
};

const fileNoteId = ({ beside }: Ready) =>
  beside.place.kind === 'comments' ? beside.place.at : undefined;

/** The base in the list, which is about what is checked out now and not always about this review. */
const listedBase = ({ newer, review }: Ready) => (newer?.branch === undefined ? review.base : '');

/** How the diff shows the current file. */
const showingOf = ({ shown, views, selected }: Pick<Ready, 'selected' | 'shown' | 'views'>) => ({
  shown: shown[selected] ?? null,
  view: views[selected] ?? null,
});

/** The document gets this event while the page closes, before the connection does. */
export const pageCloses = 'lagotto:pageCloses';

/** Nothing where the reader cannot pick a folder. */
const requestProject = ({ picksFolders }: { readonly picksFolders?: boolean }) =>
  picksFolders === true ? ReviewMessage.RequestedProject() : undefined;

/** Says which folder the reader dropped on the window. */
export const dropsFolder = 'lagotto:dropsFolder';

/** The letters of a project’s name that always show beside a long branch. */
const shortName = 8;

/** The name of the project on screen, once the host has read the choices. */
const openProject = ({ repositories }: Pick<Ready, 'repositories'>) =>
  repositories.filter(({ current }) => current).map(({ name }) => name);

export const ReviewViewNoDeps = ReviewDefinition.make({
  init: (context) => context.set({ state: 'loading' }).run(ReadReview.make({})),
  update: {
    ...selectingUpdates,
    ...steppingUpdates,
    ...searchingUpdates,
    ...searchingTextUpdates,
    ...showingUpdates,
    ...markingUpdates,
    ...sortingUpdates,
    ...commentingUpdates,
    ...copyingUpdates,
    ...choosingUpdates,
    ...choosingBaseUpdates,
    ...loadingUpdates,
    ...stoppingUpdates,
    ...sinceUpdates,
    ...switchingUpdates,
    ...openingProjectUpdates,
    ...openingUpdates,
    ...besidingUpdates,
    ...namingUpdates,
    ...openingUnchangedUpdates,
  },
  view: (h, model) => {
    if (model.state === 'empty') {
      return drawStart(h, model, h.props.picksFolders === true);
    }

    if (model.state === 'loading') {
      return h.main.class('notice', 'noticePage').children('Reading changes…');
    }

    const { review, selected, listed, waiting, selection, choices } = model;
    const onScreen = shownFiles(model);
    const { grouping, layout, oneFile, wrap, hideWhitespace, sidebar } = choices;
    const { font, textSize, tabWidth, commentKey } = choices;
    const hidden = model.hidden.length;
    const filtering = isNarrowed(model);
    const alone = onlyShown(model);
    const isPart = selection.length > 0 || model.visiting !== undefined;
    const fileFolds = describeFiles({ listed: onScreen, closed: model.closed });
    const { counted } = describeSearch(model);
    const named = wentTo(shownName(model));
    const file = review.files[selected];
    const total = review.files.length;
    const done = doneIn(model);
    const isDoneToo = model.updated.some((index) => done.has(index));
    const updated = isDoneToo ? model.updated.filter((index) => !done.has(index)) : model.updated;
    const clearing = clearable(model).length;
    const unread = returnable(model);

    const kinds = pickableKinds(model);
    const noMatches = drawNoMatches(h, model);

    const resizing = resizePanel(choices);

    const detail = file
      ? h.section.class('detail').children(
          drawHeading(h, model),
          h.p.class('reachedChange').attr('aria-live', 'polite').children(model.reached),
          DiffView(h, {
            onEmit: {
              Scrolled: ({ index }) => ReviewMessage.ViewedFile({ index }),
              PassedEnd: ({ files }) => ReviewMessage.PassedEnd({ files }),
              ReachedChange: ({ index, line, removed }) =>
                ReviewMessage.ReachedChange({ index, line, removed }),
              ChangedClosed: ({ closed }) => ReviewMessage.ChangedClosed({ closed }),
              ChangedShown: ({ files }) => ReviewMessage.ChangedShown({ files }),
              ChangedLayout: (changed) => ReviewMessage.ChangedLayout({ layout: changed.layout }),
              StartedCopy: () => ReviewMessage.CompletedNotice(),
              FailedCopy: () => ReviewMessage.FailedCopy(),
              FoundPlaces: (found) => ReviewMessage.FoundPlaces({ ...found, by: 'diff' }),
              OfferedCopy: ({ available }) => ReviewMessage.OfferedCopy({ available }),
              ToggledWhitespace: ({ index }) => ReviewMessage.ToggledWhitespace({ index }),
              TurnedFile: ({ index }) => ReviewMessage.TurnedFile({ index }),
              SkippedFile: ({ index }) => ReviewMessage.SkippedFile({ index }),
              FoundNoChange: () => ReviewMessage.FoundNoChange(),
              PassedChanges: ({ index, direction }) =>
                ReviewMessage.PassedChanges({ index, direction }),
              PressedEscape: () => ReviewMessage.ClearedSelection(),
              LocatedLine: ({ index, line }) => ReviewMessage.LocatedLine({ index, line }),
              AskedName: ({ at, wentOn }) =>
                ReviewMessage.AskedName({ at: nameIn(review.files, at), wentOn }),
              MarkedLines: ({ picked, viewed, go }) =>
                ReviewMessage.MarkedLines({ picked, viewed, go }),
              PressedComment: () => ReviewMessage.PressedComment(),
              ChangedComment: ({ comment }) => ReviewMessage.ChangedComment({ comment }),
              DroppedComment: ({ comment }) => ReviewMessage.DroppedComment({ comment }),
              StoppedAt: ({ place }) => ReviewMessage.StoppedAt({ place }),
            },
            props: {
              version: model.version,
              files: review.files,
              listed: onScreen,
              leftFor: model.leftFor,
              viewed: model.viewed,
              finishing: finishedIn(model),
              parts: model.parts,
              changed: model.changed,
              cleared: model.cleared,
              comments: model.comments,
              newer: outdatedFiles(model),
              updated,
              rendered: choices.rendered,
              layout,
              wrap,
              font,
              textSize,
              tabWidth,
              commentKey,
              ...searchIn(model),
              ...startIn(model),
              place: model.place,
              holdsCurrent: model.holdsCurrent,
              takesClosest: isLoadedSince(model),
              noteId: fileNoteId(model),
              ...(model.line && { line: model.line }),
              ...(named && { named }),
              hideWhitespace,
              exposed: model.exposed,
              act: model.act,
              target: model.target,
              sequence: model.sequence,
              stays: model.placed === model.sequence,
            },
            fallback: () => h.p.class('notice').children('Cannot display changes.'),
          }),
          noMatches,
          drawPause(h, model),
          drawOpening(h, model),
        )
      : drawEmpty(h, model);

    const shown = selection.length > 0 ? listed.length : countMatching(model);

    const showSidebar = sidebarButton(h, {
      compared: review.branch + ' against ' + review.base,
      counted,
      hiding: describeOutside(model.hiddenBy),
      partial: shown < total,
      pressed: turnSidebar(true),
    });

    const load = drawLoad(h, model);
    const wayBack = sidebar ? null : showSidebar;
    const otherBase = drawOtherBase(h, model);
    const since = drawSinceAlone(h, model);

    const viewMenu = ViewMenu(h, {
      onEmit: {
        PickedGrouping: (picked) =>
          ReviewMessage.PickedChoices({ changes: { grouping: picked.grouping } }),
        PickedLayout: (picked) =>
          ReviewMessage.PickedChoices({ changes: { layout: picked.layout } }),
        PickedOneFile: ({ on }) => ReviewMessage.PickedChoices({ changes: { oneFile: on } }),
        PickedWrap: (picked) => ReviewMessage.PickedChoices({ changes: { wrap: picked.wrap } }),
        PickedWhitespace: ({ hide }) =>
          ReviewMessage.PickedChoices({ changes: { hideWhitespace: hide } }),
        FoldedFiles: ({ closed }) => ReviewMessage.FoldedFiles({ closed }),
      },
      props: {
        grouping,
        layout,
        drawn: model.drawn,
        oneFile,
        wrap,
        hideWhitespace,
        folds: fileFolds,
      },
      fallback: () => h.span('Cannot change the view.'),
    });

    const settingsButton = button(h, 'icon', ReviewMessage.RequestedSettings({}))
      .attr('aria-label', commands.settings.name)
      .attr('aria-haspopup', 'dialog')
      .attrs(commandTip(commands.settings))
      .children(drawIcon(h, icons.settings));

    const collapsed = sidebar ? undefined : '';
    const names = openProject(model);
    const heading = [...names, nameReview(review)];

    const project = names.map((name) => {
      const isShort = name.length <= shortName ? '' : undefined;

      return h.span.class('project').attr('data-short', isShort).children(name);
    });

    // Another branch is another review, so nothing in it goes on from this one.
    const main = reviewRoot(h, model)
      .key([review.repository, review.folder, review.branch].join('\n'))
      .class('review')
      .attr('data-collapsed', collapsed)
      .attr('data-outdated', load.mark)
      .attr('data-since', since.mark)
      .attr('data-beside', besideMark(model))
      .attr('data-syntax', choices.syntaxTheme)
      .children(
        // One element, so that the buttons can come and go without drawing the rest again.
        h.div.class('corner').children(wayBack, otherBase, load.alone, since.alone),
        h.aside.class('sidebar').children(
          h.header.class('sidebarHeader').children(
            Logo(h, {}),
            h.div.class('compared').children(
              h.h1.class('branch').children(
                button(h, 'link', ReviewMessage.OpenedSwitcher())
                  .attr('aria-haspopup', 'dialog')
                  .attrs(tip(commands.branches.name, heading.join(' '), keysOf(commands.branches)))
                  .attrs(menuFor('branch'))
                  .children(project, h.span.class('branchName').children(nameReview(review))),
              ),
              drawBase(h, model),
            ),
            load.inSidebar,
            commentsButton(h, model),
          ),
          drawViews(h, model),
          h.div.class('fileTools').children(
            FileFilter(h, {
              onEmit: {
                TypedQuery: ({ query }) => ReviewMessage.TypedQuery({ query }),
                PickedKind: ({ kind }) => ReviewMessage.PickedKind({ kind }),
                TypedOnly: ({ patterns }) => ReviewMessage.TypedOnly({ patterns }),
                TypedHide: ({ patterns }) =>
                  ReviewMessage.PickedChoices({ changes: { hide: patterns } }),
                PressedEnter: () => ReviewMessage.PressedEnter(),
                PressedDown: () => ReviewMessage.PressedDown(),
                PressedEscape: () => ReviewMessage.ClearedSearch(),
                PickedSettings: () => ReviewMessage.RequestedSettings({ page: 'files' }),
              },
              props: {
                query: model.query,
                kinds,
                total,
                only: model.only,
                hide: choices.hide,
                hidden,
                hiddenBy: model.hiddenBy,
              },
              fallback: () => h.p.class('notice').children('Cannot filter the files.'),
            }),
          ),
          FileTree(h, {
            onEmit: {
              Selected: ({ index }) => ReviewMessage.ClickedFile({ index }),
              ChangedFolders: ({ folders }) => ReviewMessage.ChangedFolders({ folders }),
              LeftTop: () => ReviewMessage.LeftList(),
              ToggledFiles: ({ files }) => ReviewMessage.ToggledFiles({ files }),
              ExtendedSelection: ({ _tag, ...range }) => ReviewMessage.ExtendedSelection(range),
              PressedEscape: () =>
                isPart && model.query === ''
                  ? ReviewMessage.ClearedSelection()
                  : ReviewMessage.ClearedSearch(),
              PickedHeading: ({ section }) =>
                section === 'Done' ? ReviewMessage.PutBackCleared() : ReviewMessage.PickedClear(),
              PickedRow: ({ index, section }) =>
                section === 'Done'
                  ? ReviewMessage.MovedFiles({ files: [index], to: 'files' })
                  : ReviewMessage.ToggledReview({ index }),
              SortedFile: ({ index, by }) => ReviewMessage.SortedFile({ index, by }),
              Dropped: ({ _tag, section, ...dropped }) =>
                ReviewMessage.MovedFiles({ ...dropped, to: placeOf(section) }),
              FocusedFolder: ({ _tag, ...folder }) => ReviewMessage.FocusedFolder(folder),
            },
            props: {
              files: review.files,
              moves: model.sequence,
              open: sidebar,
              grouped: grouping === 'kind',
              filtering: isPicking(model),
              sections: model.sections,
              selection,
              outside: model.outside,
              viewed: model.viewed,
              changed: model.changed,
              queue: model.queue,
              cleared: model.cleared,
              commented: Array.from(new Set(model.comments.map(commentedFile))),
              actions: listActions(clearing, unread.length, keysOf(commands.queue)),
              parts: model.parts.map(({ index, left }) => ({ index, left })),
              hideWhitespace,
              exposed: model.exposed,
              updated,
              outdated: outdatedFiles(model),
              selected,
              fold: model.foldFolders,
            },
            fallback: () => h.p.class('notice').children('Cannot display the files.'),
          }),
          h.footer
            .class('sidebarFooter')
            .children(
              drawUndo(h, model),
              drawSelection(h, model),
              drawListState(h, model),
              viewMenu,
              settingsButton,
            ),
          h.div
            .class('resizer', 'fileEdge')
            .attr('role', 'separator')
            .attr('aria-orientation', 'vertical')
            .attr('aria-label', 'Width of changed files')
            .attr('tabindex', '0')
            .onMount(resizing),
        ),
        detail,
        drawBeside(h, model),
        drawHiddenBelow(h, model),
        Tooltip(h, {}),
        switcherDialog(h, {
          ...model.switcher,
          ...placeOfReader(model),
          projects: projectsOf(model.repositories),
          typed: (query) => ReviewMessage.TypedBranch({ query }),
          entered: ReviewMessage.EnteredBranch(),
          closed: ReviewMessage.ClosedSwitcher(),
          picked: (folder) => ReviewMessage.PickedBranch({ folder }),
          named: (name) => ReviewMessage.PickedProject({ name }),
          turnedQuiet: ReviewMessage.TurnedQuiet(),
          openedProject: requestProject(h.props),
        }),
        settingsDialog(h, {
          ...model.settings,
          choices,
          lacksFont: model.lacksFont,
          fonts: model.fonts,
          review,
          hiddenBy: model.hiddenBy,
          passed: model.passed,
          problem: describeProblem(model),
          closed: ReviewMessage.ClosedSettings(),
          focusedFont: ReviewMessage.FocusedFont(),
          repositories: model.repositories,
          pickedPage: (page) => ReviewMessage.OpenedSettings({ page }),
          pickedScope: (scope) => ReviewMessage.PickedScope({ scope }),
          changed: (changes) => ReviewMessage.PickedChoices({ changes }),
          restored: (setting, changes) =>
            ReviewMessage.PickedChoices({ changes, restored: setting }),
        }),
        keyboardPicture(h, {
          open: model.keyboard,
          letters: choices.letters,
          closed: ReviewMessage.ClosedKeyboard(),
        }),
        ActionMenu(h, {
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
            HidFiles: ({ pattern }) =>
              ReviewMessage.PickedChoices({ changes: { hideAlso: [pattern] } }),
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
            OpenedMenu: () => ReviewMessage.CompletedNotice(),
            StartedCopy: () => ReviewMessage.CompletedNotice(),
            FailedCopy: () => ReviewMessage.FailedCopy(),
          },
          props: {
            paths: review.files.map(({ path }) => path),
            branch: review.branch,
            closed: model.closed,
            shown: model.shown,
            views: model.views,
            shownBeside: model.shownBeside,
            viewed: model.viewed,
            deleted: review.files.flatMap((one, index) => (one.status === 'D' ? [index] : [])),
            alone,
            listed,
            waiting,
            queued: model.queue.map(({ index }) => index),
            unread,
            clearable: clearing,
            selection,
            folderFolds: model.folders,
          },
          fallback: () => h.span('Menus unavailable'),
        }),
        drawAlerts(h, model),
      );

    // The menu can be open while another review takes the place of this one.
    return h.div.class('window').children(
      main,
      CommandMenu(h, {
        onEmit: {
          PickedGrouping: (picked) =>
            ReviewMessage.PickedChoices({ changes: { grouping: picked.grouping } }),
          PickedLayout: (picked) =>
            ReviewMessage.PickedChoices({ changes: { layout: picked.layout } }),
          PickedOneFile: ({ on }) => ReviewMessage.PickedChoices({ changes: { oneFile: on } }),
          PickedWrap: (picked) => ReviewMessage.PickedChoices({ changes: { wrap: picked.wrap } }),
          PickedWhitespace: ({ hide }) =>
            ReviewMessage.PickedChoices({ changes: { hideWhitespace: hide } }),
          PickedRendered: ({ rendered }) => ReviewMessage.PickedChoices({ changes: { rendered } }),
          PickedKind: ({ kind }) => ReviewMessage.PickedKind({ kind }),
          PickedAll: () => showAll(model),
          PickedOnly: () => ReviewMessage.PickedOnly({ index: selected }),
          PickedWhole: () => ReviewMessage.TurnedWhole({ index: selected }),
          PickedView: () => ReviewMessage.TurnedView({ index: selected }),
          PickedFile: (picked) => ReviewMessage.PickedFile(Struct.omit(picked, ['_tag'])),
          TypedFile: ({ query }) => ReviewMessage.TypedFile({ query }),
          PickedUnchanged: (picked) => ReviewMessage.PickedUnchanged(Struct.omit(picked, ['_tag'])),
          OpenedBases: () => ReviewMessage.OpenedBases(),
          PickedBase: ({ name }) => ReviewMessage.PickedBase({ name }),
          PickedViewed: () => ReviewMessage.PickedViewed(),
          PickedReview: () => ReviewMessage.ToggledReview({}),
          PickedPutOff: () => ReviewMessage.PutOff({}),
          PickedClear: () => ReviewMessage.PickedClear(),
          PickedUndo: () => ReviewMessage.PickedUndo(),
          PickedPutBack: () => ReviewMessage.PutBackCleared(),
          PickedComments: () => ReviewMessage.ShowedComments(),
          PickedDeleteComments: () => ReviewMessage.RequestedRemoval(),
          PickedBranch: () => ReviewMessage.CopiedBranch(),
          PickedOpenProject: () => ReviewMessage.RequestedProject(),
          PickedSidebar: () => turnSidebar(!sidebar),
          PickedSettings: ({ _tag, ...asked }) => ReviewMessage.RequestedSettings(asked),
          FoldedFiles: ({ closed }) => ReviewMessage.FoldedFiles({ closed }),
          FoldedFolders: ({ closed }) => ReviewMessage.FoldedFolders({ closed }),
          PickedWidth: () => ReviewMessage.PressedWidth(),
          PickedHotkey: ({ id }) => afterHotkey[id],
        },
        props: {
          picksFolders: h.props.picksFolders === true,
          grouping,
          layout,
          drawn: model.drawn,
          oneFile,
          wrap,
          hideWhitespace,
          rendered: choices.rendered,
          kinds,
          filtering,
          viewed: isSelectedViewed(model),
          ...showingOf(model),
          deleted: file?.status === 'D',
          copyable: model.copyable,
          waiting,
          moving: movedTogether(model),
          clearable: clearing,
          undoable: model.undoable.length > 0,
          returnable: unread.length,
          deletable: model.comments.length,
          restorable: model.deletedComments.length > 0,
          movedDiff: stepBehind(model.beside) !== undefined,
          comparable: hasSince(model),
          files: review.files,
          order: model.order,
          listed: offered(model),
          alone,
          selected,
          recent: model.recent,
          unchanged: model.foundUnchanged,
          related: belongingIn(model),
          base: listedBase(model),
          bases: model.bases,
          basesProblem: model.basesProblem,
          askedBases: model.askedBases,
          used: model.used,
          fileFolds,
          folderFolds: model.folders,
        },
        fallback: () => h.span('Commands unavailable'),
      }),
    );
  },
  subscriptions: ({ model }) => {
    const load = [
      ...hotkey(commands.load, ReviewMessage.RequestedLoad()),
      // It also stops the browser from reloading the page.
      ...hotkey(reloadKey, ReviewMessage.RequestedLoad(), { whileModal: true }),
    ];

    const drops = HtmlSubscription.onCustomEvent(dropsFolder, ({ detail }) =>
      Predicate.isString(detail) ? ReviewMessage.DroppedProject({ folder: detail }) : undefined,
    );

    if (model.state !== 'ready') {
      return model.state === 'empty'
        ? [HtmlSubscription.shortcuts(load, { preventDefault: true }), drops]
        : [];
    }

    const { open } = model.settings;
    const canUndo = model.deletedComments.length > 0;

    // A text field undoes its own changes.
    const undo = canUndo
      ? [commands.undoDelete, undoLetter].flatMap((command) =>
          hotkey(command, ReviewMessage.PressedUndoDelete(), { whileTyping: false }),
        )
      : [];

    const turnSettings = open ? ReviewMessage.ClosedSettings() : ReviewMessage.OpenedSettings({});

    const isSwitching = model.switcher.open;
    const isPictured = model.keyboard;

    const turnKeyboard = isPictured
      ? ReviewMessage.ClosedKeyboard()
      : ReviewMessage.OpenedKeyboard();

    // In an open dialog, nothing else stops a letter that is turned off.
    const turnsPicture = model.choices.letters
      ? hotkey(commands.keyboard, turnKeyboard, { whileModal: isPictured })
      : [];

    const turnSwitcher = isSwitching
      ? ReviewMessage.ClosedSwitcher()
      : ReviewMessage.OpenedSwitcher();

    const { version, visible } = model;

    const looks = Subscription.make('changes', version, () => {
      const look = Effect.gen(function* () {
        const connections = yield* Connections;
        const { findChanges } = yield* connections.at(version);

        return yield* findChanges();
      });

      return Stream.map(lookNowAndThen(look), (found) =>
        ReviewMessage.LookedAgain({ version, found }),
      );
    });

    const finds = Subscription.make('since', version, () => Stream.fromEffect(findSince(version)));

    // The first list would otherwise keep the reader waiting while Git looks at every worktree.
    const settles = Subscription.make('settles', true, () =>
      Stream.fromEffect(Effect.as(Effect.sleep('1 second'), ReviewMessage.SettledIn())),
    );

    const silence = Subscription.make('letters', true, () =>
      Stream.callback<never>(() => Effect.map(Effect.abortSignal, silenceLetters)),
    );

    const passes = passingOf(model);

    return [
      ...(visible ? [looks] : []),
      ...(model.choices.letters ? [] : [silence]),
      ...passes,
      ...(isUnread(model.switcher) ? [settles] : []),
      ...(model.since ? [] : [finds]),
      relatesOf(model),
      HtmlSubscription.onCustomEvent(pageCloses, ReviewMessage.ClosedPage()),
      drops,
      HtmlSubscription.onVisibility((next) => ReviewMessage.TurnedVisible({ visible: next })),
      HtmlSubscription.keySequences(
        [
          ...hotkey(commands.end, ReviewMessage.PressedEnd({ direction: 1 })),
          ...twoLetters<Message>(
            commands.start.key,
            {
              [commands.start.key]: ReviewMessage.PressedEnd({ direction: -1 }),
              [commands.names.key]: ReviewMessage.PressedName(),
            },
            ReviewMessage.MistookLetter(),
          ),
          ...hotkey(commands.halfDown, ReviewMessage.PressedHalf({ direction: 1 })),
          ...hotkey(commands.halfUp, ReviewMessage.PressedHalf({ direction: -1 })),
          ...hotkey(
            commands.search,
            ReviewMessage.RequestedSearch({ closes: true, returns: false }),
          ),
          ...hotkey(searchSlash, ReviewMessage.RequestedSearch({ closes: false, returns: true })),
          ...hotkey(commands.nextChange, ReviewMessage.PressedNextChange()),
          ...hotkey(commands.previousChange, ReviewMessage.PressedPreviousChange()),
          ...hotkey(commands.nextFile, ReviewMessage.PressedNextFile()),
          ...hotkey(commands.previousFile, ReviewMessage.PressedPreviousFile()),
          ...hotkey(commands.nextPlace, ReviewMessage.PressedPlace({ back: false })),
          ...hotkey(commands.previousPlace, ReviewMessage.PressedPlace({ back: true })),
          ...hotkey(commands.viewed, ReviewMessage.PickedViewed()),
          ...hotkey(commands.reviewComment, ReviewMessage.RequestedReviewComment()),
          ...hotkey(commands.fileComment, ReviewMessage.PressedFileComment({ index: undefined })),
          ...hotkey(commands.comment, ReviewMessage.PressedComment()),
          ...hotkey(commands.copyPlace, ReviewMessage.PressedCopyPlace()),
          ...hotkey(commands.copyComments, ReviewMessage.PressedCopyComments()),
          ...undo,
          ...hotkey(commands.editor, ReviewMessage.PickedEditor({})),
          ...hotkey(commands.queue, ReviewMessage.ToggledReview({})),
          ...hotkey(commands.putOff, ReviewMessage.PutOff({})),
          ...load,
          // Before the key without Shift, which would match too.
          ...hotkey(commands.sidebar, turnSidebar(!model.choices.sidebar)),
          ...hotkey(commands.beside, ReviewMessage.PressedBeside()),
          ...hotkey(commands.backInDiff, ReviewMessage.WentBackInDiff()),
          ...hotkey(commands.since, ReviewMessage.PressedSince()),
          ...hotkey(commands.names, ReviewMessage.PressedName()),
          ...hotkey(commands.openBeside, ReviewMessage.PressedOpenBeside()),
          ...hotkey(commands.areaLeft, ReviewMessage.MovedArea({ direction: -1 })),
          ...hotkey(commands.areaRight, ReviewMessage.MovedArea({ direction: 1 })),
          // The arrows move the cursor in a text field.
          ...hotkey(
            { ...commands.areaLeft, key: 'ArrowLeft' },
            ReviewMessage.MovedArea({ direction: -1 }),
            { whileTyping: false },
          ),
          ...hotkey(
            { ...commands.areaRight, key: 'ArrowRight' },
            ReviewMessage.MovedArea({ direction: 1 }),
            { whileTyping: false },
          ),
          ...turnsPicture,
          ...hotkey(commands.settings, turnSettings, { whileModal: open }),
          ...hotkey(commands.branches, turnSwitcher, { whileModal: isSwitching }),
        ],
        { preventDefault: true },
      ),
    ];
  },
});

export const ReviewView = ReviewViewNoDeps.pipe(Component.provide(hostLayer));
