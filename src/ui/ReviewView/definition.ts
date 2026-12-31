import { Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';

import { Bases, PickedBase } from '../../core/bases.ts';
import { ChoiceChanges, Choices } from '../../core/choices/choices.ts';
import { Outside } from '../../core/hiddenFiles.ts';
import { LineRange, Lines } from '../../core/lineRanges.ts';
import { OpenedLast } from '../../core/opened/last.ts';
import {
  Cleared,
  Code,
  Comment,
  CommentCode,
  ConfirmedComment,
  Comments,
  Covered,
  EditedFile,
  FileLine,
  Found,
  FoundChanges,
  Mark,
  ListedBranches,
  Marks,
  OpenedLines,
  Part,
  Placed,
  Queued,
  ReadingPlace,
  Repository,
  Review,
  ReviewFile,
  ShownComment,
  View,
  NameAt,
  NamePlaces,
} from '../../core/review.ts';
import { NewProject, Work } from '../../core/t3/work.ts';
import { Folds, Section } from '../../kit/FileTree/model.ts';
import { Beside, BesideKind } from '../beside/beside.ts';
import { Act } from '../DiffView/acts.ts';
import { FileView, InWhole, Shown, ShownFile, Spot } from '../DiffView/DiffView.ts';
import { HiddenBy } from '../hiding.ts';
import { Answer, Finishing } from '../narrowing.ts';
import { T3Connection } from '../settingsDialog/drawT3.ts';
import { Page, Setting } from '../settingsDialog/settingsDialog.ts';
import { Switcher } from '../switcher.ts';
import { DrawnLayout } from '../ViewMenu.ts';
import { NameAnswer } from './names/answers.ts';
import { FoundCommit, t3Messages } from './updates/connectingT3/messages.ts';

const FileState = Schema.Struct({
  viewed: Schema.Boolean,
  part: Schema.UndefinedOr(Part),
  replaced: Schema.UndefinedOr(Part),
  changed: Schema.Boolean,
  cleared: Schema.UndefinedOr(Cleared),
});

const Step = Schema.Struct({
  at: Schema.UndefinedOr(Schema.Int),
  line: Schema.UndefinedOr(Spot),
  deleted: Schema.Array(Schema.String),
  files: Schema.Array(
    Schema.Struct({
      index: Schema.Int,
      before: FileState,
      after: FileState,
      queued: Schema.Boolean,
      total: Schema.Int,
      quiet: Schema.Boolean,
    }),
  ),
  before: Schema.Array(Queued),
  after: Schema.Array(Queued),
});

const PresentedFile = Schema.Struct({
  ...ReviewFile.fields,
  group: Schema.String,
  kind: Schema.String,
  label: Schema.String,
  note: Schema.optionalKey(Schema.String),
  /** The path as the page shows it, when nobody could see all of its characters. */
  shownPath: Schema.optionalKey(Schema.String),
  closed: Schema.optionalKey(Schema.Boolean),
  /** Whether the review leaves it alone. */
  unchanged: Schema.optionalKey(Schema.Boolean),
  inWhole: Schema.optionalKey(InWhole),
});

export const PresentedReview = Schema.Struct({
  ...Review.fields,
  files: Schema.Array(PresentedFile),
});

/** Lines to copy with the path of their file, and with a comment when they are for that. */
export const PlaceToCopy = Schema.Struct({
  /** Missing for a file that the review leaves alone. */
  index: Schema.optionalKey(Schema.Int),
  path: Schema.String,
  status: Schema.String,
  comment: Schema.optionalKey(Schema.String),
  covered: Covered,
});

/** What the reader marked, and which files moved. */
export const changesToSave = {
  marks: Schema.Array(Mark),
  places: Schema.optionalKey(Schema.Array(Placed)),
};

export const Load = Schema.Struct({
  /** It waits until every mark is saved, so that the newer version has them. */
  step: Schema.Literals(['none', 'waiting', 'reading']),
  /** The version last asked for. */
  version: Schema.Int,
  /** The newest changes, or another view of those that are loaded. */
  view: Schema.Literals(['newest', 'since', 'whole']),
  /** The branch to compare with, when the reader picked one. */
  base: Schema.optionalKey(PickedBase),
  /** The branch left by an answer that a mark came before. The host says it only once. */
  left: Review.fields.leftBase,
  /** The worktree to load, when it is not the one on screen. */
  folder: Schema.optionalKey(Schema.String),
  /** The project on screen, to remove once everything is saved. Nothing is read then. */
  removes: Schema.optionalKey(Schema.String),
  /** What the start page lists if the worktree does not load, once the project on screen is removed. */
  start: Schema.optionalKey(OpenedLast),
});

/** The comments that were copied, and the version that was on screen then. */
export const copiedComments = {
  version: Schema.Int,
  comments: Schema.Array(Schema.Struct({ id: Schema.String, text: Schema.String })),
};

export const changedChoices = {
  changes: ChoiceChanges,
};

/** Without edits, there is nothing to compare with either. */
const foundEdits = {
  opened: Schema.Finite,
  when: Schema.String,
  isCopied: Schema.Boolean,
  edits: Schema.Int,
  files: Schema.Array(EditedFile),
};

/** A project that was just taken off the list, for as long as that can be undone with a button. */
export const Removed = Schema.Struct({
  project: Repository,
  /** The review that was on screen, when it was of this project. */
  folder: Schema.optionalKey(Schema.String),
});

const askedSettings = {
  page: Schema.optionalKey(Page),
  setting: Schema.optionalKey(Setting),
  /** The project whose page opens, if not the one on screen. */
  project: Schema.optionalKey(Schema.String),
};

export const ReviewMessage = UiSchema.TaggedEnum({
  LoadedReview: {
    review: Review,
    marks: Marks,
    comments: Comments,
    place: Schema.optional(ReadingPlace),
    choices: Choices,
    repositories: Schema.Array(Repository),
    problem: Schema.optionalKey(Schema.String),
    settingsProblem: Schema.optionalKey(Schema.String),
  },
  /** There is no review to show, with the ones to go back to. */
  FoundNothing: {
    ...OpenedLast.fields,
    problem: Schema.optionalKey(Schema.String),
  },
  /** Opens one of those. */
  PickedOpened: { folder: Schema.String },
  RequestedLoad: {},
  ClickedLoad: {},
  LookedAgain: { version: Schema.Int, found: FoundChanges },
  TurnedVisible: { visible: Schema.Boolean },
  LoadedAgain: {
    version: Schema.Int,
    review: Review,
    marks: Marks,
    comments: Comments,
    place: Schema.optional(ReadingPlace),
    notTaken: Schema.optionalKey(Schema.String),
    /** What was chosen for the project of another review. */
    chosen: Schema.optionalKey(
      Schema.Struct({ choices: Choices, repositories: Schema.Array(Repository) }),
    ),
    /** What to show of it, when the reader was among the edits and there are some again. */
    edits: Schema.optionalKey(
      Schema.Struct({
        found: Schema.Struct(foundEdits),
        review: Review,
        marks: Marks,
        comments: Comments,
      }),
    ),
  },
  /** The reader stopped scrolling here. */
  StoppedAt: { place: ReadingPlace },
  SavedPlace: {},
  FailedLoad: { version: Schema.Int, message: Schema.String },
  ClosedLoadProblem: {},
  RequestedProject: {},
  /** Dropped a folder on the window. */
  DroppedProject: { folder: Schema.String },
  /** Without a folder, the reader picked none. */
  FoundProject: { folder: Schema.NullOr(Schema.String) },
  FailedProject: { message: Schema.String },
  /** By its Git folder. */
  PickedRemove: { project: Schema.String },
  /** Taken off the list, with the reviews to go to when it was on screen. */
  RemovedProject: { project: Schema.String, ...OpenedLast.fields },
  FailedRemoval: { message: Schema.String },
  FailedRestore: { removed: Removed, message: Schema.String },
  PickedRestore: {},
  RestoredProject: { removed: Removed },
  ClosedRemoved: {},
  PassedRemoved: {},
  RequestedBases: {},
  OpenedBases: {},
  FoundBases: { bases: Bases },
  FailedBases: { message: Schema.String },
  PickedBase: { name: Schema.NullOr(Schema.String) },
  ClosedBaseNotice: {},
  UsedVersion: {},
  PressedSince: {},
  PickedView: { view: View },
  FoundSince: { version: Schema.Int, ...foundEdits },
  FailedSince: { version: Schema.Int, message: Schema.String },
  ClosedSinceProblem: {},
  NotedCopy: {},
  FailedNoteCopy: { version: Schema.Int, message: Schema.String },
  /** Asked for in a menu, which gives the focus back first. */
  RequestedSwitcher: {},
  OpenedSwitcher: {},
  /** The review has been on screen for a moment, so that other work no longer holds it up. */
  SettledIn: {},
  ClosedSwitcher: {},
  FadedSwitcher: {},
  WaitedForProject: { opening: Schema.Int },
  TypedBranch: { query: Schema.String },
  /** Shows all branches of a project, by filling in its name. */
  PickedProject: { name: Schema.String },
  WentToEnd: {},
  /** Enter before the branches are known. */
  EnteredBranch: {},
  FoundBranches: { repository: Schema.String, found: ListedBranches },
  FailedBranches: { repository: Schema.String, message: Schema.String },
  /** Without a number when they cannot be counted. */
  CountedLeft: { folder: Schema.String, left: Schema.optionalKey(Schema.Int) },
  PickedBranch: { folder: Schema.String },
  ViewedFile: { index: Schema.Int },
  PassedEnd: { files: Schema.Array(Schema.Int) },
  ClickedFile: { index: Schema.Int },
  ToggledFiles: { files: Schema.Array(Schema.Int) },
  ExtendedSelection: {
    files: Schema.Array(Schema.Int),
    from: Schema.optionalKey(Schema.Array(Schema.Int)),
    adding: Schema.Boolean,
  },
  PickedOnly: { index: Schema.Int },
  ClearedSelection: {},
  ClickedClearSelection: {},
  PickedFile: { index: Schema.Int, lines: Schema.optionalKey(LineRange) },
  TypedQuery: { query: Schema.String },
  /** `closes` says that it closes the search when the reader is in its field. */
  RequestedSearch: { closes: Schema.Boolean },
  /** `selected` is what is selected in the diff. */
  PressedSearch: { again: Schema.Boolean, selected: Schema.String },
  RequestedFilter: {},
  TypedText: { text: Schema.String },
  /** Asked for the next or previous place in the list beside the diff. */
  PressedPlace: { back: Schema.Boolean },
  /** N or Shift+N repeats, because the reader keeps it down. */
  HeldPlaceKey: { back: Schema.Boolean },
  SteppedMatch: { back: Schema.Boolean },
  EnteredMatches: {},
  LeftMatches: {},
  PressedEnter: {},
  FoundText: { query: Schema.String, found: Found },
  FailedSearch: { query: Schema.String, message: Schema.String },
  ClosedSearchProblem: {},
  ClickedMatch: { row: Schema.Int },
  ToggledMatches: { file: Schema.Int },
  ClearedSearch: {},
  PressedDown: {},
  LeftList: {},
  PassedList: {},
  MovedFocus: {},
  PickedKind: { kind: Schema.String },
  TypedOnly: { patterns: Schema.String },
  ClickedShowAll: {},
  PickedChoices: { changes: ChoiceChanges, restored: Schema.optionalKey(Setting) },
  SavedChoices: { ...changedChoices },
  FailedSave: { ...changedChoices, message: Schema.String },
  ClosedProblem: {},
  ClosedFileProblem: {},
  RequestedSettings: askedSettings,
  OpenedSettings: askedSettings,
  PickedScope: { scope: Schema.UndefinedOr(Schema.String) },
  ClosedSettings: {},
  /** Asked for from a menu, which has to give the focus back first. */
  RequestedKeyboard: {},
  OpenedKeyboard: {},
  ClosedKeyboard: {},
  ...t3Messages,
  FocusedFont: {},
  CheckedFont: { lacksFont: Schema.Boolean },
  FoundFonts: { fonts: Schema.Array(Schema.String) },
  /** With `aside`, in the area, which leaves the diff at the file that the reader has there. */
  ToggledViewed: { index: Schema.Int, aside: Schema.optionalKey(Schema.Boolean) },
  /** Without a file, these are about the current one. */
  ToggledReview: { index: Schema.optionalKey(Schema.Int) },
  PutOff: { index: Schema.optionalKey(Schema.Int) },
  PickedClear: {},
  PickedUndo: {},
  SortedFile: { index: Schema.Int, by: Schema.Int },
  /** Put files in a list. In the queue they go before a file, or else last. */
  MovedFiles: {
    files: Schema.Array(Schema.Int),
    to: Schema.Literals(['review', 'files', 'done']),
    before: Schema.optionalKey(Schema.Int),
  },
  PutBackCleared: {},
  /** The keyboard is on a folder, or no longer. A heading holds no files to act on. */
  FocusedFolder: { files: Schema.optionalKey(Schema.Array(Schema.Int)) },
  ToggledWhitespace: { index: Schema.Int },
  TurnedFile: { index: Schema.Int },
  SkippedFile: { index: Schema.Int },
  FoundNoChange: {},
  PickedViewed: {},
  MarkedLines: {
    picked: Schema.Array(
      Schema.Struct({
        index: Schema.Int,
        lines: Lines,
        quiet: Schema.optionalKey(Schema.Boolean),
      }),
    ),
    viewed: Schema.Boolean,
    go: Schema.Boolean,
    aside: Schema.optionalKey(Schema.Boolean),
  },
  PickedLines: {},
  PickedSelectLines: {},
  SavedMarks: { ...changesToSave },
  FailedMarks: { ...changesToSave, message: Schema.String },
  ClosedMarksProblem: {},
  /** Asked for in a menu, which gives the focus back first. */
  RequestedFileComment: { index: Schema.optionalKey(Schema.Int) },
  PressedFileComment: { index: Schema.UndefinedOr(Schema.Int) },
  PickedReviewComment: {},
  RequestedReviewComment: {},
  StartedReviewComment: { id: Schema.String },
  EndedReviewComment: { id: Schema.String, focus: Schema.Boolean },
  RequestedComment: {},
  PressedComment: {},
  ChangedComment: { comment: ShownComment, before: Schema.optionalKey(Schema.String) },
  DroppedComment: { comment: ShownComment, before: Schema.optionalKey(Schema.String) },
  PickedRedo: {},
  ClosedDeleted: {},
  PassedDeleted: {},
  SavedComments: { saved: Schema.Array(ConfirmedComment) },
  ClosedCommentNotice: {},
  FailedComments: { comments: Schema.Array(Comment), message: Schema.String },
  ClosedCommentsProblem: {},
  ClosedPage: {},
  PressedNextChange: {},
  PressedPreviousChange: {},
  PassedChanges: { index: Schema.Int, direction: Schema.Literals([1, -1]) },
  ReachedChange: { index: Schema.Int, line: Schema.Int, removed: Schema.Boolean },
  PressedNextFile: {},
  PressedPreviousFile: {},
  /** Shift+J or Shift+K repeats, because the reader keeps it down. */
  HeldFileKey: { direction: Schema.Literals([1, -1]) },
  ToggledFile: { index: Schema.Int },
  TurnedWhole: { index: Schema.Int },
  TurnedView: { index: Schema.Int },
  FoldedFiles: { closed: Schema.Boolean },
  FoldedFolders: { closed: Schema.Boolean },
  ChangedFolders: { folders: Folds },
  /** Without a file, it is the one that the reader is at. */
  PickedEditor: { index: Schema.optionalKey(Schema.Int) },
  LocatedLine: FileLine.fields,
  OpenedEditor: {},
  FailedEditor: { message: Schema.String },
  ClosedEditorProblem: {},
  CopiedSelection: {},
  CopiedBeside: {},
  RequestedCommentBeside: {},
  PressedCommentBeside: {},
  OfferedCopy: { available: Schema.Boolean },
  ChangedClosed: { closed: Schema.Array(Schema.Int) },
  ChangedShown: { files: Schema.Array(ShownFile) },
  ChangedLayout: { layout: DrawnLayout },
  CopiedBranch: {},
  FailedCopy: {},
  CompletedNotice: {},
  LeftSidebar: {},
  FocusedDiff: {},
  PressedBeside: {},
  ClosedBeside: {},
  /** The focus left an area that lies over the diff. */
  UncoveredDiff: {},
  WentBack: {},
  WentBackInDiff: {},
  PressedCenter: {},
  /** Half a page down (1) or up (-1). */
  PressedHalf: { direction: Schema.Literals([1, -1]) },
  /** To the end of the diff (1) or its start (-1). */
  PressedEnd: { direction: Schema.Literals([1, -1]) },
  /** The same for what shows beside the diff. */
  PressedHalfBeside: { direction: Schema.Literals([1, -1]) },
  WentToEndBeside: { direction: Schema.Literals([1, -1]) },
  /** A letter that means nothing after the one before it. */
  MistookLetter: {},
  ReturnedBeside: {},
  ShowedComments: {},
  /** Asked for from a menu, which has to give the focus back first. */
  RequestedBesideMenu: {},
  PressedBesideMenu: {},
  ClosedBesideMenu: {},
  /** Pressed a hotkey for another list, with its key. */
  PressedPastBesideMenu: { key: Schema.String },
  PickedBeside: { kind: BesideKind },
  /** Typed to find a file. */
  TypedFile: { query: Schema.String },
  FoundRelated: { version: Schema.Int, path: Schema.String, paths: Schema.Array(Schema.String) },
  FoundUnchanged: { version: Schema.Int, paths: Schema.Array(Schema.String) },
  PickedUnchanged: { path: Schema.String, lines: Schema.optionalKey(LineRange) },
  OpenedUnchanged: {
    version: Schema.Int,
    path: Schema.String,
    file: Schema.optionalKey(ReviewFile),
    problem: Schema.optionalKey(Schema.String),
  },
  PressedName: {},
  /** The same in the area, where the key also closes the list. */
  PressedNameBeside: {},
  /** Asks about the name in a line that the search found, or in the current one. */
  AskedMatch: { row: Schema.optionalKey(Schema.Int) },
  /** Without a name, says whether the reader went on to something else since the last one. */
  AskedName: { at: Schema.UndefinedOr(NameAt), wentOn: Schema.optionalKey(Schema.Boolean) },
  FoundName: {
    version: Schema.Int,
    by: Schema.String,
    found: Schema.UndefinedOr(NamePlaces),
  },
  FailedName: { version: Schema.Int, by: Schema.String, message: Schema.String },
  ToggledUnknown: {},
  ClickedNamedPlace: { row: Schema.Int },
  /** Asked for in a menu, which gives the focus back first. */
  RequestedOpenBeside: {},
  PressedOpenBeside: {},
  /** Without a file, it is the one that the reader is at. */
  OpenedBeside: { index: Schema.optionalKey(Schema.Int) },
  ChoseComment: { id: Schema.String },
  ClickedComment: { id: Schema.String },
  RemovedComment: { id: Schema.String },
  RequestedRemoval: {},
  RemovedComments: { version: Schema.Int },
  PressedShowInDiff: {},
  LocatedBeside: FileLine.fields,
  SteppedBeside: { direction: Schema.Literals([1, -1]) },
  TurnedWholeBeside: { index: Schema.Int },
  TurnedViewBeside: { index: Schema.Int },
  /** How the area shows its file. */
  ChangedShownBeside: { file: ShownFile },
  SetShare: { share: Schema.Finite },
  PressedWidth: {},
  MovedArea: { direction: Schema.Literals([1, -1]) },
  PressedCopyComments: {},
  ReadCode: { version: Schema.Int, code: Schema.Array(CommentCode) },
  CopiedComments: copiedComments,
  PressedCopyPlace: {},
  /** The same in the area, for its file or for the row that has the focus. */
  PressedCopyPlaceBeside: {},
  /** The row that has the focus in a list of places, if one has. */
  AskedPlaceRow: { row: Schema.optionalKey(Schema.Int) },
  /** None when there is nothing to copy there. */
  FoundPlaces: {
    version: Schema.Int,
    places: Schema.Array(Schema.Struct({ index: Schema.Int, covered: Covered })),
    by: Schema.Literals(['diff', 'beside']),
    /** The only file there, when the review leaves it alone. */
    path: Schema.optionalKey(Schema.String),
  },
  ReadPlaces: {
    version: Schema.Int,
    read: Schema.Array(Schema.Struct({ place: PlaceToCopy, code: Code })),
  },
  FailedPlaces: {},
  CopiedPlace: { name: Schema.String },
  /** The reader pressed a key, so what was said last can go. */
  /** A key was pressed after the reader was told this. */
  PassedNotice: { told: Schema.String },
});

const ReviewModel = Schema.Union([
  Schema.Struct({
    state: Schema.Literal('loading'),
    opensNext: Schema.optionalKey(Schema.String),
  }),
  Schema.Struct({
    state: Schema.Literal('empty'),
    ...OpenedLast.fields,
    problem: Schema.UndefinedOr(Schema.String),
    removed: Schema.UndefinedOr(Removed),
  }),
  Schema.Struct({
    state: Schema.Literal('ready'),
    review: PresentedReview,
    /** Which version of the review is on screen. Loading the changes again makes the next one. */
    version: Schema.Int,
    load: Load,
    loadProblem: Schema.UndefinedOr(Schema.String),
    /** How many edits came since an earlier load, once that is known. */
    since: Schema.UndefinedOr(
      Schema.Struct({
        /** When that was loaded, and how to say it. */
        opened: Schema.Finite,
        when: Schema.String,
        /** Whether the reader copied comments then. */
        isCopied: Schema.Boolean,
        edits: Schema.Int,
        /** The files with edits, with their kinds as the filter names them. */
        files: Schema.Array(Schema.Struct({ ...EditedFile.fields, group: Schema.String })),
        /** Whether the reader has yet to look at them. */
        isNew: Schema.Boolean,
      }),
    ),
    /** The start of the edits that the reader looked at last, until loading brings other code. */
    seenSince: Schema.UndefinedOr(Schema.Finite),
    sinceProblem: Schema.UndefinedOr(Schema.String),
    /** The whole review as the reader left it, while only those edits are on screen. */
    whole: Schema.UndefinedOr(
      Schema.Struct({
        files: Schema.Array(PresentedFile),
        queue: Schema.Array(Queued),
        past: Schema.Array(Step),
        future: Schema.Array(Step),
        /** The file that the reader was in, when it has no edits to show. */
        left: Schema.optionalKey(Schema.Int),
        /** What showed first among the edits, to tell whether the reader picked something else. */
        arrived: Schema.Struct({
          selected: Schema.Int,
          selection: Schema.Array(Schema.Int),
          pinned: Schema.UndefinedOr(Schema.Int),
        }),
        selection: Schema.Array(Schema.Int),
        anchor: Schema.Array(Schema.Int),
        pinned: Schema.UndefinedOr(Schema.Int),
        closed: Schema.Array(Schema.Int),
        viewed: Schema.Array(Schema.Int),
        changed: Schema.Array(Schema.Int),
        updated: Schema.Array(Schema.Int),
        exposed: Schema.Array(Schema.Int),
        order: Schema.Array(Schema.Int),
        sorted: Schema.Array(Schema.Int),
        listed: Schema.Array(Schema.Int),
      }),
    ),
    /** Where the reader left the review, until newer changes load. */
    place: Schema.UndefinedOr(ReadingPlace),
    /** The file whose first change this version starts at, instead of where the reader was. */
    startsAt: Schema.UndefinedOr(Schema.Int),
    /** Whether this version is another view of what was on screen, with the current change in place. */
    holdsCurrent: Schema.Boolean,
    switcher: Switcher,
    /** The other worktrees that were on screen, the last one first. */
    visited: Schema.Array(Schema.String),
    /** What changed since this version was read, as far as the last look says. */
    newer: Schema.UndefinedOr(FoundChanges),
    /** What another computer pushed that is not here. */
    pushed: Schema.UndefinedOr(FoundCommit),
    /** Whether anybody can see the window. */
    visible: Schema.Boolean,
    /** The file that the reader was in, for a moment after a load without it. */
    gone: Schema.UndefinedOr(Schema.String),
    groups: Schema.Array(Schema.Struct({ name: Schema.String, count: Schema.Int })),
    query: Schema.String,
    kinds: Schema.Array(Schema.String),
    only: Schema.String,
    pinned: Schema.UndefinedOr(Schema.Int),
    selection: Schema.Array(Schema.Int),
    anchor: Schema.Array(Schema.Int),
    /** What to search the text for, beside the diff. */
    text: Schema.String,
    found: Schema.UndefinedOr(Answer),
    /** The chosen match, among all of them. */
    at: Schema.Int,
    /** Whether the reader went to it in the diff. */
    atMatch: Schema.Boolean,
    /** Enter came before the answer. It counts as long as the diff stays where it was. */
    waits: Schema.UndefinedOr(Schema.Struct({ back: Schema.Boolean, sequence: Schema.Int })),
    /** The files that show their matches in the list. */
    openMatches: Schema.Array(Schema.Int),
    searchProblem: Schema.UndefinedOr(Schema.String),
    /** The paths last found among the files that the review leaves alone. */
    foundUnchanged: Schema.Array(Schema.String),
    /** What belongs to the file that was last current for a moment. */
    related: Schema.Struct({ path: Schema.String, paths: Schema.Array(Schema.String) }),
    /** The version that the host answers about, which follows the one on screen. */
    used: Schema.Int,
    /** The branches to compare with, or why they cannot be listed. */
    bases: Schema.UndefinedOr(Bases),
    basesProblem: Schema.UndefinedOr(Schema.String),
    /** Whether the list was opened, so that it can still be open or on its way. */
    openedBases: Schema.Boolean,
    askedBases: Schema.Int,
    /** Why the review compares with another branch than the reader chose, until it is closed. */
    baseNotice: Schema.UndefinedOr(Schema.String),
    /** Those of them that were opened in this version, or why one cannot be. */
    unchanged: Schema.Array(
      Schema.Struct({
        /**
         * The version that has its pages. After a load, the file on screen keeps an older one until it
         * is read again.
         */
        version: Schema.Int,
        path: Schema.String,
        file: Schema.optionalKey(PresentedFile),
        problem: Schema.optionalKey(Schema.String),
      }),
    ),
    /** The names that the reader asked about, as far as the area can go back to them. */
    names: Schema.Array(NameAnswer),
    choices: Choices,
    /** Choices that could not be saved. They go with the next save. */
    unsaved: ChoiceChanges,
    /** Choices that are being saved, the oldest first, which the host may not know yet. */
    saving: Schema.Array(ChoiceChanges),
    /** The files that show their whitespace changes although the others hide them. */
    exposed: Schema.Array(Schema.Int),
    /** Why choices are unsaved, until they are saved or it is closed. */
    problem: Schema.UndefinedOr(Schema.String),
    /** What is wrong with each file of choices, until a save replaces that file or it is closed. */
    choicesProblem: Schema.UndefinedOr(Schema.String),
    settingsProblem: Schema.UndefinedOr(Schema.String),
    /** What is wrong with lagotto.json, until it is closed. */
    fileProblem: Schema.UndefinedOr(Schema.String),
    viewed: Schema.Array(Schema.Int),
    parts: Schema.Array(Part),
    replaced: Schema.Array(Part),
    /** Files that changed after they were viewed. */
    changed: Schema.Array(Schema.Int),
    /** The files to review, in order. */
    queue: Schema.Array(Queued),
    cleared: Schema.Array(Cleared),
    /** The files that were just cleared, until the reader sorts or marks another one. */
    undoable: Schema.Array(Schema.Int),
    reading: Schema.UndefinedOr(Schema.Struct({ path: Schema.String, spot: Spot })),
    past: Schema.Array(Step),
    future: Schema.Array(Step),
    /** The files in the folder that the keyboard is on, or nothing when it is elsewhere. */
    pointed: Schema.UndefinedOr(Schema.Array(Schema.Int)),
    /** Files that came with a load, until the reader has been there. */
    updated: Schema.Array(Schema.Int),
    /** Marks that could not be saved. They go with the next save. */
    unsavedMarks: Schema.Array(Mark),
    /** Files whose move to or from the queue could not be saved. They go with the next save too. */
    unsavedPlaces: Schema.Array(Schema.Int),
    /** Which of them came out of the queue. */
    unsavedWaited: Schema.Array(Schema.Int),
    /** How many saves of marks have no answer yet. */
    saves: Schema.Int,
    /** What is wrong with the saved marks, until it is fixed or closed. */
    marksProblem: Schema.UndefinedOr(Schema.String),
    comments: Schema.Array(ShownComment),
    unsavedComments: Schema.Array(Comment),
    savingComments: Schema.Boolean,
    confirmedComments: Schema.Array(ConfirmedComment),
    commentNotice: Schema.UndefinedOr(Schema.String),
    /** What is wrong with the saved comments, until it is fixed or closed. */
    commentsProblem: Schema.UndefinedOr(Schema.String),
    deletedComments: Schema.Array(
      Schema.Struct({ comments: Schema.Array(ShownComment), order: Schema.Array(Schema.String) }),
    ),
    /** How many of them the message offers to bring back. The hotkey still reaches the others. */
    justDeleted: Schema.Int,
    /** Every file as it is sorted by folder or kind. */
    sorted: Schema.Array(Schema.Int),
    order: Schema.Array(Schema.Int),
    sections: Schema.Array(Section),
    /** The files in the queue that the tree or the diff shows, in order. */
    waiting: Schema.Array(Schema.Int),
    /** The files in the tree, those of them that the reader can select, and those in the diff. */
    matching: Schema.Array(Schema.Int),
    rows: Schema.Array(Schema.Int),
    listed: Schema.Array(Schema.Int),
    /** The files that the filter leaves out. */
    hidden: Schema.Array(Schema.Int),
    hiddenBy: HiddenBy,
    outside: Schema.UndefinedOr(Schema.Int),
    visiting: Schema.UndefinedOr(Schema.Int),
    finishing: Schema.UndefinedOr(Finishing),
    /** The places that Show all passes over until the next reload. */
    passed: Schema.Array(Outside),
    /** The repositories that Settings can change, by name. */
    repositories: Schema.Array(Repository),
    settings: Schema.Struct({
      open: Schema.Boolean,
      page: Schema.UndefinedOr(Page),
      /** The Git folder of the project whose page shows, or nothing for the list of all. */
      scope: Schema.UndefinedOr(Schema.String),
      /** The branch that counted as the default one when Settings opened. */
      wasDefault: Schema.optionalKey(Schema.String),
    }),
    removed: Schema.UndefinedOr(Removed),
    /** Whether the picture of the keyboard is open. */
    keyboard: Schema.Boolean,
    t3: T3Connection,
    /** What T3 does in the repositories of the reader. */
    work: Schema.Array(Work),
    newProjects: Schema.Array(NewProject),
    /** Whether the font that the reader wants cannot draw code. */
    lacksFont: Schema.Boolean,
    /** The fonts to suggest, once the reader goes to the field for one. */
    fonts: Schema.Array(Schema.String),
    selected: Schema.Int,
    /**
     * The files that a filter left out while each shows alone, the first one first, until the reader
     * goes to another file.
     */
    leftFor: Schema.Array(Schema.Int),
    /** The files last jumped from, the newest first. */
    recent: Schema.Array(Schema.Int),
    act: Act,
    target: Schema.Int,
    /** The file that the reader last went to, rather than scrolled to. */
    wentTo: Schema.UndefinedOr(Schema.Int),
    /** The line last asked for, for a move to one. */
    line: Schema.UndefinedOr(Spot),
    sequence: Schema.Int,
    beside: Beside,
    /** Whether the short list of what can be beside the diff is open. */
    besideMenu: Schema.Boolean,
    hasReviewEditor: Schema.optionalKey(Schema.Boolean),
    /** The file and line of the change last jumped to, for a screen reader. */
    reached: Schema.String,
    closed: Schema.Array(Schema.Int),
    shown: Schema.Array(Shown),
    views: Schema.Array(FileView),
    /** How the area shows its file, once its diff has said so. */
    shownBeside: Schema.UndefinedOr(ShownFile),
    /** The lines on show that can be outside the diff, which a text search goes through too. */
    opened: Schema.Array(OpenedLines),
    folders: Folds,
    foldFolders: Schema.Struct({ closed: Schema.Boolean, sequence: Schema.Int }),
    copyFailed: Schema.Boolean,
    /** Whose answer the last copy waits for. Any other answer is for an older one. */
    copying: Schema.UndefinedOr(Schema.Literals(['diff', 'beside', 'places', 'comments'])),
    /** What was just copied, or why a key did nothing. */
    told: Schema.UndefinedOr(Schema.String),
    /** The move that went to a place in a list, while the reader has not gone on from there. */
    placed: Schema.UndefinedOr(Schema.Int),
    /** Where a step to the next or previous file stopped at the end of a list. */
    paused: Schema.UndefinedOr(
      Schema.Struct({
        from: Schema.Int,
        direction: Schema.Literals([1, -1]),
        sequence: Schema.Int,
      }),
    ),
    /** Why a file did not open in the editor, until the next try or until it is closed. */
    editorProblem: Schema.UndefinedOr(Schema.String),
    /** Whether something in the diff is selected. */
    copyable: Schema.Boolean,
    drawn: DrawnLayout,
  }),
]);

/** The review without its drawing and what its messages do. */
export const ReviewDefinition = Html.component({
  name: 'ReviewView',
  props: Schema.Struct({
    /** Whether the reader can pick a folder, which a browser cannot. */
    picksFolders: Schema.optionalKey(Schema.Boolean),
  }),
  model: ReviewModel,
  message: ReviewMessage,
});

/** The review once it is open. */
export type Ready = Extract<typeof ReviewDefinition.model.Type, { state: 'ready' }>;
export type Empty = Extract<typeof ReviewDefinition.model.Type, { state: 'empty' }>;

export type Message = typeof ReviewMessage.Type;
