import { Component, Mount } from 'effect/ui';
import { HtmlSubscription } from 'effect/ui/html';

import type { Choices } from '../../core/choices/choices.ts';
import { addPattern } from '../../core/pathPatterns/pathPatterns.ts';
import { ResizePanel } from '../../kit/controls/resizer.ts';
import { FileTree } from '../../kit/FileTree/FileTree.ts';
import { menuFor } from '../../kit/overlays/contextMenu.ts';
import { tip, Tooltip } from '../../kit/overlays/Tooltip.ts';
import { ActionMenu } from '../ActionMenu.ts';
import { CommandMenu } from '../CommandMenu/CommandMenu.ts';
import { commands, hotkey, keysOf } from '../commands.ts';
import { DiffView } from '../DiffView/DiffView.ts';
import { FileFilter } from '../FileFilter.ts';
import { onlyShown, shownFiles } from '../fileSelection.ts';
import { describeFiles } from '../folding.ts';
import { describeOutside } from '../hiding.ts';
import { Logo } from '../Logo.ts';
import { clearable, countMatching, describeSearch, isPicking, isSearching } from '../narrowing.ts';
import { listActions, placeOf, returnable } from '../queue.ts';
import { settingsDialog } from '../settingsDialog/settingsDialog.ts';
import { sidebarButton } from '../sidebarButton.ts';
import { matchAt } from '../textSearch/textSearch.ts';
import { doneIn, isSelectedViewed, viewedCount } from '../viewed.ts';
import { ViewMenu } from '../ViewMenu.ts';
import type { Ready } from './definition.ts';
import { ReviewDefinition, ReviewMessage } from './definition.ts';
import {
  drawAlerts,
  drawHeading,
  drawHiddenBelow,
  drawMatches,
  drawNoMatches,
  drawPause,
  drawSelection,
  drawShowAll,
  drawUndo,
  isNarrowed,
  offered,
  showAll,
  turnSidebar,
} from './drawing.ts';
import { hostLayer, ReadReview } from './host.ts';
import { openingUpdates } from './opening.ts';
import { choosingUpdates } from './updates/choosing.ts';
import { commentingUpdates } from './updates/commenting.ts';
import { markingUpdates } from './updates/marking.ts';
import { searchingUpdates } from './updates/searching.ts';
import { selectingUpdates } from './updates/selecting.ts';
import { showingUpdates } from './updates/showing.ts';
import { sortingUpdates } from './updates/sorting.ts';
import { steppingUpdates } from './updates/stepping.ts';

/** What the commands do that only have a hotkey, when the command menu runs them. */
const afterHotkey = {
  search: ReviewMessage.RequestedSearch(),
  nextChange: ReviewMessage.PressedNextChange(),
  previousChange: ReviewMessage.PressedPreviousChange(),
  nextFile: ReviewMessage.PressedNextFile(),
  previousFile: ReviewMessage.PressedPreviousFile(),
  viewedChange: ReviewMessage.PickedLines(),
  comment: ReviewMessage.RequestedComment(),
  undoDelete: ReviewMessage.PressedUndoDelete(),
  editor: ReviewMessage.PickedEditor({}),
  copy: ReviewMessage.CopiedSelection(),
};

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

const searchIn = ({ found, at }: Pick<Ready, 'found' | 'at'>) => {
  const place = found && matchAt(found.lines, at);

  return place ? { search: { query: found.query, lines: found.lines, ...place } } : {};
};

/** The review for tests, which bring a host of their own. */
export const reviewWithoutHost = ReviewDefinition.make({
  init: (context) => context.set({ state: 'loading' }).run(ReadReview.make({})),
  update: {
    ...selectingUpdates,
    ...steppingUpdates,
    ...searchingUpdates,
    ...showingUpdates,
    ...markingUpdates,
    ...sortingUpdates,
    ...commentingUpdates,
    ...choosingUpdates,
    ...openingUpdates,
  },
  view: (h, model) => {
    if (model.state === 'failed') {
      return h.main
        .class('notice', 'noticePage')
        .children(
          h.h1.class('noticeHeading').children('Review unavailable'),
          h.p.class('noticeText').attr('role', 'alert').children(model.error),
        );
    }

    if (model.state === 'loading') {
      return h.main.class('notice', 'noticePage').children('Reading changes…');
    }

    const { review, selected, listed, waiting, selection, choices } = model;
    const onScreen = shownFiles(model);
    const { grouping, layout, oneFile, wrap, hideWhitespace, sidebar } = choices;
    const { font, textSize, tabWidth, commentKey } = choices;
    const hidden = model.hidden.length;
    const searching = isSearching(model);
    const filtering = isNarrowed(model);
    const alone = onlyShown(model);
    const isPart = selection.length > 0 || model.visiting !== undefined;
    const fileFolds = describeFiles({ listed: onScreen, closed: model.closed });
    const searchingMark = searching ? '' : undefined;
    const { counted, status } = describeSearch(model);
    const file = review.files[selected];
    const total = review.files.length;
    const cleared = doneIn(model).size - model.viewed.length;
    const counts = viewedCount(h, { viewed: model.viewed.length, cleared }, total);
    const clearing = clearable(model).length;
    const unread = returnable(model);

    const kinds = model.groups.map((group) => ({
      ...group,
      picked: model.kinds.includes(group.name),
    }));

    const noMatches = drawNoMatches(h, model);

    const resizing = resizePanel(choices);

    const detail = file
      ? h.section.class('detail').children(
          drawHeading(h, model),
          h.p.class('reachedChange').attr('aria-live', 'polite').children(model.reached),
          DiffView(h, {
            onEmit: {
              Scrolled: ({ index }) => ReviewMessage.ViewedFile({ index }),
              ReachedChange: ({ index, line, removed }) =>
                ReviewMessage.ReachedChange({ index, line, removed }),
              ChangedClosed: ({ closed }) => ReviewMessage.ChangedClosed({ closed }),
              ChangedShown: ({ files }) => ReviewMessage.ChangedShown({ files }),
              ChangedLayout: (changed) => ReviewMessage.ChangedLayout({ layout: changed.layout }),
              StartedCopy: () => ReviewMessage.CompletedNotice(),
              FailedCopy: () => ReviewMessage.FailedCopy(),
              OfferedCopy: ({ available }) => ReviewMessage.OfferedCopy({ available }),
              ToggledViewed: ({ index }) => ReviewMessage.ToggledViewed({ index }),
              ToggledReview: ({ index }) => ReviewMessage.ToggledReview({ index }),
              PutOff: ({ index }) => ReviewMessage.PutOff({ index }),
              ToggledWhitespace: ({ index }) => ReviewMessage.ToggledWhitespace({ index }),
              TurnedFile: ({ index }) => ReviewMessage.TurnedFile({ index }),
              SkippedFile: ({ index }) => ReviewMessage.SkippedFile({ index }),
              PassedChanges: ({ index, direction }) =>
                ReviewMessage.PassedChanges({ index, direction }),
              PressedEscape: () => ReviewMessage.ClearedSelection(),
              LocatedLine: ({ index, line }) => ReviewMessage.LocatedLine({ index, line }),
              MarkedLines: ({ picked, viewed, go }) =>
                ReviewMessage.MarkedLines({ picked, viewed, go }),
              ChangedComment: ({ comment }) => ReviewMessage.ChangedComment({ comment }),
              DroppedComment: ({ comment }) => ReviewMessage.DroppedComment({ comment }),
            },
            props: {
              files: review.files,
              listed: onScreen,
              viewed: model.viewed,
              parts: model.parts,
              changed: model.changed,
              cleared: model.cleared,
              waiting,
              comments: model.comments,
              rendered: choices.rendered,
              layout,
              wrap,
              font,
              textSize,
              tabWidth,
              commentKey,
              ...searchIn(model),
              hideWhitespace,
              exposed: model.exposed,
              act: model.act,
              target: model.target,
              sequence: model.sequence,
            },
            fallback: () => h.p.class('notice').children('Cannot display changes.'),
          }),
          noMatches,
          drawPause(h, model),
        )
      : h.section.class('notice').children('No changes since the merge base.');

    const shown = selection.length > 0 ? listed.length : countMatching(model);

    const showSidebar = sidebarButton(h, {
      open: sidebar,
      compared: review.branch + ' against ' + review.base,
      counted,
      hiding: describeOutside(model.hiddenBy),
      partial: shown < total,
      pressed: turnSidebar(!sidebar),
    });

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
        PickedSettings: () => ReviewMessage.RequestedSettings({}),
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

    const collapsed = sidebar ? undefined : '';

    return h.main
      .class('review')
      .attr('data-collapsed', collapsed)
      .attr('data-syntax', choices.syntaxTheme)
      .children(
        showSidebar,
        h.aside.class('sidebar').children(
          h.header.class('sidebarHeader').children(
            Logo(h, {}),
            h.div.class('compared').children(
              h.h1
                .class('branch')
                .attrs(tip(review.branch, 'Current branch'))
                .attrs(menuFor('branch'))
                .attr('tabindex', '0')
                .children(review.branch),
              h.p
                .class('base')
                .attrs(tip(review.base, 'What the branch is compared with'))
                .children('against ' + review.base),
            ),
          ),
          h.div.class('fileTools').children(
            FileFilter(h, {
              onEmit: {
                TypedQuery: ({ query }) => ReviewMessage.TypedQuery({ query }),
                PickedMode: ({ mode }) => ReviewMessage.PickedMode({ mode }),
                PickedKind: ({ kind }) => ReviewMessage.PickedKind({ kind }),
                TypedOnly: ({ patterns }) => ReviewMessage.TypedOnly({ patterns }),
                TypedHide: ({ patterns }) =>
                  ReviewMessage.PickedChoices({ changes: { hide: patterns } }),
                PressedSearch: ({ _tag, ...pressed }) => ReviewMessage.PressedSearch(pressed),
                PressedEnter: ({ back }) => ReviewMessage.PressedEnter({ back }),
                PressedDown: () => ReviewMessage.PressedDown(),
                PressedEscape: () => ReviewMessage.ClearedSearch(),
                PickedSettings: () => ReviewMessage.RequestedSettings({ page: 'files' }),
              },
              props: {
                query: model.query,
                mode: model.mode,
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
          drawMatches(h, model),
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
              Dropped: ({ _tag, section, ...dropped }) =>
                ReviewMessage.MovedFiles({ ...dropped, to: placeOf(section) }),
              FocusedFolder: ({ _tag, ...folder }) => ReviewMessage.FocusedFolder(folder),
            },
            props: {
              files: review.files,
              moves: model.sequence,
              open: sidebar && !model.found,
              grouped: grouping === 'kind',
              filtering: isPicking(model),
              sections: model.sections,
              selection,
              outside: model.outside,
              viewed: model.viewed,
              changed: model.changed,
              queue: model.queue,
              cleared: model.cleared,
              actions: listActions(clearing, unread.length, keysOf(commands.review)),
              parts: model.parts.map(({ index, left }) => ({ index, left })),
              hideWhitespace,
              exposed: model.exposed,
              selected,
              fold: model.foldFolders,
            },
            fallback: () => h.p.class('notice').children('Cannot display the files.'),
          }),
          h.footer
            .class('sidebarFooter')
            .attr('data-searching', searchingMark)
            .children(
              h.p.class('filesCount').attr('role', 'status').children(status),
              drawShowAll(h, model),
              drawUndo(h, model),
              drawSelection(h, model),
              counts,
              viewMenu,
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
        drawHiddenBelow(h, model),
        Tooltip(h, {}),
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
            PickedRendered: ({ rendered }) =>
              ReviewMessage.PickedChoices({ changes: { rendered } }),
            PickedKind: ({ kind }) => ReviewMessage.PickedKind({ kind }),
            PickedAll: () => showAll(model),
            PickedOnly: () => ReviewMessage.PickedOnly({ index: selected }),
            PickedFile: ({ index }) => ReviewMessage.PickedFile({ index }),
            PickedViewed: () => ReviewMessage.PickedViewed(),
            PickedReview: () => ReviewMessage.ToggledReview({}),
            PickedPutOff: () => ReviewMessage.PutOff({}),
            PickedClear: () => ReviewMessage.PickedClear(),
            PickedUndo: () => ReviewMessage.PickedUndo(),
            PickedPutBack: () => ReviewMessage.PutBackCleared(),
            PickedSidebar: () => turnSidebar(!sidebar),
            PickedSettings: ({ _tag, ...asked }) => ReviewMessage.RequestedSettings(asked),
            FoldedFiles: ({ closed }) => ReviewMessage.FoldedFiles({ closed }),
            FoldedFolders: ({ closed }) => ReviewMessage.FoldedFolders({ closed }),
            PickedHotkey: ({ id }) => afterHotkey[id],
          },
          props: {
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
            deleted: file?.status === 'D',
            copyable: model.copyable,
            waiting,
            clearable: clearing,
            undoable: model.undoable.length > 0,
            returnable: unread.length,
            restorable: model.deletedComments.length > 0,
            files: review.files,
            order: model.order,
            listed: offered(model),
            alone,
            selected,
            recent: model.recent,
            fileFolds,
            folderFolds: model.folders,
          },
          fallback: () => h.span('Commands unavailable'),
        }),
        settingsDialog(h, {
          ...model.settings,
          choices,
          lacksFont: model.lacksFont,
          fonts: model.fonts,
          review,
          hiddenBy: model.hiddenBy,
          passed: model.passed,
          problem: model.problem,
          closed: ReviewMessage.ClosedSettings(),
          focusedFont: ReviewMessage.FocusedFont(),
          repositories: model.repositories,
          pickedPage: (page) => ReviewMessage.OpenedSettings({ page }),
          pickedScope: (scope) => ReviewMessage.PickedScope({ scope }),
          changed: (changes) => ReviewMessage.PickedChoices({ changes }),
          restored: (setting, changes) =>
            ReviewMessage.PickedChoices({ changes, restored: setting }),
        }),
        ActionMenu(h, {
          onEmit: {
            ToggledFile: ({ index }) => ReviewMessage.ToggledFile({ index }),
            TurnedWhole: ({ index }) => ReviewMessage.TurnedWhole({ index }),
            ToggledViewed: ({ index }) => ReviewMessage.ToggledViewed({ index }),
            PickedOnly: ({ index }) => ReviewMessage.PickedOnly({ index }),
            PickedEditor: (picked) => ReviewMessage.PickedEditor(picked),
            ToggledReview: ({ _tag, ...about }) => ReviewMessage.ToggledReview(about),
            PutOff: ({ _tag, ...about }) => ReviewMessage.PutOff(about),
            PutBack: ({ files }) => ReviewMessage.MovedFiles({ files, to: 'files' }),
            PickedClear: () => ReviewMessage.PickedClear(),
            FoldedFiles: ({ closed }) => ReviewMessage.FoldedFiles({ closed }),
            FoldedFolders: ({ closed }) => ReviewMessage.FoldedFolders({ closed }),
            HidFiles: ({ pattern }) =>
              ReviewMessage.PickedChoices({
                changes: { hide: addPattern(choices.hide, pattern) },
              }),
            CopiedSelection: () => ReviewMessage.CopiedSelection(),
            MarkedSelection: () => ReviewMessage.PickedLines(),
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
            viewed: model.viewed,
            deleted: review.files.flatMap((one, index) => (one.status === 'D' ? [index] : [])),
            alone,
            listed,
            waiting,
            unread,
            clearable: clearing,
            selection,
            folds: fileFolds,
            folderFolds: model.folders,
          },
          fallback: () => h.span('Menus unavailable'),
        }),
        drawAlerts(h, model),
      );
  },
  subscriptions: ({ model }) => {
    if (model.state !== 'ready') {
      return [];
    }

    const { open } = model.settings;
    const canUndo = model.deletedComments.length > 0;

    // A text field undoes its own changes.
    const undo = canUndo
      ? hotkey(commands.undoDelete, ReviewMessage.PressedUndoDelete(), { whileTyping: false })
      : [];

    const turnSettings = open ? ReviewMessage.ClosedSettings() : ReviewMessage.OpenedSettings({});

    return [
      HtmlSubscription.shortcuts(
        [
          ...hotkey(commands.nextChange, ReviewMessage.PressedNextChange()),
          ...hotkey(commands.previousChange, ReviewMessage.PressedPreviousChange()),
          ...hotkey(commands.nextFile, ReviewMessage.PressedNextFile()),
          ...hotkey(commands.previousFile, ReviewMessage.PressedPreviousFile()),
          ...hotkey(commands.viewed, ReviewMessage.PickedViewed()),
          ...hotkey(commands.comment, ReviewMessage.PressedComment()),
          ...undo,
          ...hotkey(commands.editor, ReviewMessage.PickedEditor({})),
          ...hotkey(commands.review, ReviewMessage.ToggledReview({})),
          ...hotkey(commands.putOff, ReviewMessage.PutOff({})),
          ...hotkey(commands.sidebar, turnSidebar(!model.choices.sidebar)),
          ...hotkey(commands.settings, turnSettings, { whileModal: open }),
        ],
        { preventDefault: true },
      ),
    ];
  },
});

export const ReviewView = Component.provide(hostLayer)(reviewWithoutHost);
