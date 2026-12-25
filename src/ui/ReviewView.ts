import { Effect, Layer, Schedule, Schema, Stream, Struct } from 'effect';
import { Command, Component, Mount, Subscription, UiSchema } from 'effect/ui';
import { Html, HtmlCommand, HtmlSubscription } from 'effect/ui/html';

import { applyChanges, ChoiceChanges, Choices, withoutChanges } from '../core/choices/choices.ts';
import { editorFault } from '../core/editor/editor.ts';
import { folderOrder } from '../core/fileGroups.ts';
import { LineRanges, Lines } from '../core/lineRanges.ts';
import { addPattern } from '../core/pathPatterns/pathPatterns.ts';
import {
  Comment,
  Comments,
  FileLine,
  Found,
  FoundChanges,
  Mark,
  Marks,
  OpenedLines,
  pageBatchLimit,
  Part,
  Cleared,
  Placed,
  Queued,
  Repository,
  Review,
  ReviewError,
  SearchedFiles,
  ShownComment,
} from '../core/review.ts';
import { button } from '../kit/controls/button.ts';
import { ResizePanel } from '../kit/controls/resizer.ts';
import { FileTree, Folds, Section } from '../kit/FileTree/FileTree.ts';
import { drawIcon } from '../kit/icons/iconElement.ts';
import { icons } from '../kit/icons/icons.ts';
import { keyHints } from '../kit/keyboard/keyHints.ts';
import { RowKeys } from '../kit/keyboard/rowKeys.ts';
import { menuFor } from '../kit/overlays/contextMenu.ts';
import { tip, Tooltip } from '../kit/overlays/Tooltip.ts';
import { plural } from '../kit/plural.ts';
import { isUsable, readFonts } from '../kit/style/codeStyle.ts';
import { ActionMenu } from './ActionMenu.ts';
import { CommandMenu } from './CommandMenu/CommandMenu.ts';
import { commands, hotkey, keysOf } from './commands.ts';
import {
  changeComment,
  drawDeleted,
  dropComment,
  failSave,
  finishSave,
  loadComments,
  startSave,
  undoDelete,
} from './comments.ts';
import type { Commented } from './comments.ts';
import { isStartingComment } from './DiffView/comments/comments.ts';
import { DiffView, Pages, Shown } from './DiffView/DiffView.ts';
import type { PageSource } from './DiffView/DiffView.ts';
import { hidesCode } from './DiffView/gaps/gaps.ts';
import { selectedLine } from './DiffView/selection/selection.ts';
import { FileFilter, Mode } from './FileFilter.ts';
import {
  extendTo,
  fileAlone,
  giveWay,
  onlyShown,
  reachable,
  select,
  showsCurrent,
  shownFiles,
  turnFiles,
} from './fileSelection.ts';
import { describeFiles } from './folding.ts';
import { describeHidden, describeOutside, HiddenBy, Outside } from './hiding.ts';
import { Logo } from './Logo.ts';
import {
  Answer,
  countMatching,
  describeSearch,
  hidesSome,
  isPicking,
  isSearching,
  narrow,
  outdate,
  searchedIn,
  clearable,
} from './narrowing.ts';
import type { Left, Narrowed } from './narrowing.ts';
import {
  clearFiles,
  clearNames,
  listActions,
  moveFiles,
  returnable,
  placeOf,
  placesOf,
  putOff,
  turnReview,
  undoClear,
} from './queue.ts';
import { lookNowAndThen } from './reload/changeWatch.ts';
import { Connections } from './reload/connections.ts';
import { hasNews, loadButton } from './reload/loadButton.ts';
import { nearestNow, sameFiles, stillListed } from './reload/sameFiles.ts';
import type { SameFiles } from './reload/sameFiles.ts';
import { controlOf, Page, Setting, settingsDialog } from './settingsDialog/settingsDialog.ts';
import { sidebarButton } from './sidebarButton.ts';
import { matchList } from './textSearch/matchList.ts';
import {
  countMatches,
  firstMatchFrom,
  isTextSearch,
  matchAt,
  matchIn,
  openAtFirst,
} from './textSearch/textSearch.ts';
import {
  doneIn,
  isSelectedViewed,
  isWaiting,
  nextUnviewed,
  turnLines,
  turnViewed,
  viewedCount,
  withFailed,
  withLeft,
  withoutSaved,
  withUnsaved,
} from './viewed.ts';
import { DrawnLayout, ViewMenu } from './ViewMenu.ts';
import { isQuiet } from './whitespace.ts';
import type { Hiding } from './whitespace.ts';

type Opened = readonly (typeof OpenedLines.Type)[];

interface Pause {
  readonly from: number;
  readonly direction: 1 | -1;
}

type Searched = Narrowed & Hiding & Parameters<typeof searchedIn>[0] & { opened: Opened };

/** Where the reader is, and which files are still to be seen after a load. */
interface Reading {
  readonly selected: number;
  readonly updated: readonly number[];
  readonly sequence: number;
}

const statusNames: Record<string, string> = {
  A: 'Added',
  D: 'Deleted',
  M: 'Modified',
  R: 'Renamed',
  '?': 'Untracked',
  T: 'Type changed',
};

const groupNames = {
  code: 'Code',
  tests: 'Tests',
  docs: 'Docs',
  config: 'Config',
  generated: 'Generated',
};

const formatFiles = (review: typeof Review.Type, { viewed, changed }: typeof Marks.Type) => {
  const closed = new Set(viewed);
  const opened = new Set(changed);

  return review.files.map((file, index) => {
    let kind = 'change';

    if (file.status === 'A' || file.status === '?') {
      kind = 'new';
    }

    if (file.status === 'D') {
      kind = 'deleted';
    }

    const status = statusNames[file.status] ?? file.status;
    const from = file.from === undefined ? '' : ' from ' + file.from;
    const mode = file.mode === undefined ? '' : ' · ' + file.mode;

    // A file that changed since it was viewed opens, so that the reviewer sees it.
    const reason = opened.has(index) ? undefined : file.reason;
    const why = reason === undefined ? '' : ' · Starts closed: ' + reason;

    // Each part leads with a separator that the first one shown does not need.
    const note = (from + mode + why).replace(/^ (?:· )?/u, '');

    return {
      ...file,
      group: groupNames[file.group],
      kind,
      label: status + from + mode + why,
      ...(note === '' ? {} : { note }),
      ...(reason === undefined && !closed.has(index) ? {} : { closed: true }),
    };
  });
};

const noFilter = { kinds: [], only: '' };

const noSelection = { selection: [], anchor: [] };

const countKinds = (files: readonly { group: string }[]) => {
  const counts = new Map<string, number>();

  for (const { group } of files) {
    counts.set(group, (counts.get(group) ?? 0) + 1);
  }

  return Array.from(counts, ([name, count]) => ({ name, count }));
};

const toggle = <T>(all: readonly T[], one: T) =>
  all.includes(one) ? all.filter((other) => other !== one) : [...all, one];

// The host lists files by kind, so only the other grouping needs an order of its own.
const orderBy = (files: readonly { path: string }[], grouping: (typeof Choices.Type)['grouping']) =>
  grouping === 'folder' ? folderOrder(files) : Array.from(files.keys());

/** Every file follows the choice for whitespace again. */
const redrawAll = <M extends Parameters<typeof withLeft>[0] & Pick<Narrowed, 'found'>>(model: M) =>
  withLeft({ ...model, exposed: [], found: outdate(model.found) });

type Diff = (typeof PresentedReview.Type)['files'][number];

const closedAtFirst = (files: readonly { closed?: boolean }[]) =>
  files.flatMap((file, index) => (file.closed === true ? [index] : []));

/** A document says what it hides once it is drawn, and a file that hides only its end once it is read. */
const shownAtFirst = (
  { gaps: all, quiet, markdown, image, picture }: Diff,
  { rendered, hideWhitespace }: typeof Choices.Type,
) => {
  const gaps = hideWhitespace && quiet ? quiet.gaps : all;
  const hasSource = markdown === true || image === true;
  const isDocument = hasSource ? rendered : picture === true;

  return !isDocument && hidesCode(gaps) ? 'part' : null;
};

/** A file counts as updated until the reader has been there and moves on. */
const updatedAfter = (
  { selected, updated }: { selected: number; updated: readonly number[] },
  index: number,
) =>
  index !== selected && updated.includes(selected)
    ? updated.filter((other) => other !== selected)
    : updated;

const moveTo = <M extends Reading>(
  model: M,
  act: 'visit' | 'open' | 'match' | 'pick' | 'file' | 'part' | 'first' | 'last' | 'comment',
  index: number,
) => ({
  ...model,
  selected: index,
  updated: updatedAfter(model, index),
  act,
  target: index,
  sequence: model.sequence + 1,
});

const recentAfter = (
  { selected, recent }: { selected: number; recent: readonly number[] },
  index: number,
) => {
  const others = recent.filter((other) => other !== selected && other !== index);

  return selected === index ? recent : [selected, ...others];
};

/**
 * Filters or searches in another way. A picked file that the filter left out goes again, but a done
 * one that the reader went to stays in the diff.
 */
const refilter = <M extends Narrowed>(
  model: M,
  change: Partial<Omit<Narrowed, 'review' | 'choices' | 'pinned'>>,
) => {
  const kept = narrow(model, change);
  const isDone = model.pinned !== undefined && doneIn(model).has(model.pinned);

  return isDone && kept.outside === undefined
    ? kept
    : narrow(model, { ...change, pinned: undefined });
};

/**
 * Ends a search. A done file that it led to stays in the diff, because the reader is there. A
 * selected one stays only as long as it is selected.
 */
const endSearch = <
  M extends Narrowed & { readonly listed: readonly number[]; readonly selected: number },
>(
  model: M,
) => {
  const { listed, selected, selection } = model;
  const isDone = listed.includes(selected) && doneIn(model).has(selected);

  const pinned = isDone && selection.length === 0 ? selected : model.pinned;

  return narrow(model, { query: '', pinned });
};

/** Goes to a file, out of the selection, the search and the filter when those leave it out. */
const openFile = <M extends Parameters<typeof select>[0] & Reading & { recent: readonly number[] }>(
  opened: M,
  index: number,
) => {
  const recent = recentAfter(opened, index);
  const stays = opened.selection.length === 0 || opened.selection.includes(index);
  const kept = stays ? opened : select(opened, []);
  const isLeaving = kept.visiting !== undefined && kept.visiting !== index;
  const model = isLeaving ? narrow(kept, { pinned: undefined }) : kept;
  // A viewed file is closed, and whoever goes to it wants to read it.
  const act = doneIn(model).has(index) ? 'open' : 'visit';

  if (model.listed.includes(index)) {
    return moveTo({ ...model, recent }, act, index);
  }

  const pinned = narrow(model, { pinned: index });

  // An answer that is still on its way knows nothing of this file, and would hide it again.
  const revealed =
    pinned.listed.includes(index) && !isTextSearch(model)
      ? pinned
      : narrow(model, { query: '', pinned: index });

  return moveTo({ ...revealed, recent }, act, index);
};

/** The line that holds the current match, which need not be in the file on screen. */
const lineAt = ({ found, at }: Pick<Narrowed, 'found'> & { at: number }) => {
  const lines = found?.lines ?? [];

  return lines[matchAt(lines, at)?.row ?? 0];
};

/** Whether a line has its number in the old version. */
const isOld = ({ kind }: { readonly kind: string }) => kind === 'removed';

/** Finds a line among newer matches. An edit above moves it, so its text comes before its number. */
const sameMatch = (
  lines: (typeof Found.Type)['lines'],
  line: (typeof Found.Type)['lines'][number],
) => {
  const own = lines.filter((other) => other.file === line.file && isOld(other) === isOld(line));
  const alike = own.filter(({ excerpt }) => excerpt.join('') === line.excerpt.join(''));
  const distance = (other: typeof line) => Math.abs(other.line - line.line);
  const [closest] = alike.toSorted((a, b) => distance(a) - distance(b));

  return closest ?? own.find((other) => other.line === line.line);
};

/**
 * Keeps the reader where they are when the same search has a new answer, because the diff now shows
 * other lines. When the current match is gone, the first one of its file takes over, or else of the
 * file on screen.
 */
const keepMatch = (
  model: Pick<Narrowed, 'found'> & {
    readonly order: readonly number[];
    readonly at: number;
    readonly selected: number;
    readonly closed: readonly number[];
    readonly openMatches: readonly number[];
  },
  { found }: Pick<Narrowed, 'found'>,
) => {
  const line = lineAt(model);

  if (!found || !line || model.found?.query !== found.query) {
    return undefined;
  }

  const { lines } = found;

  const near = [line.file, model.selected].find((index) =>
    lines.some(({ file }) => file === index),
  );

  if (near === undefined) {
    return undefined;
  }

  const nth = matchAt(model.found.lines, model.at)?.nth ?? 0;

  const row = lines.indexOf(sameMatch(lines, line) ?? line);

  // The limit can cut the last line short.
  const isGone = nth >= (lines[row]?.count ?? 0);
  const at = isGone ? firstMatchFrom(lines, model.order, near) : matchIn(lines, row) + nth;
  const known = new Set(model.found.lines.map(({ file }) => file));
  const added = openAtFirst(lines, model.closed).filter((file) => !known.has(file));

  return { at, openMatches: [...model.openMatches, ...added] };
};

/** Makes a match the current one and goes to it, or only to its file while that stays closed. */
const showMatch = <M extends Narrowed & Reading>(
  model: M,
  at: number,
  closed: readonly number[] = [],
) => {
  const line = lineAt({ ...model, at });

  if (!line) {
    return { ...model, at };
  }

  const act = closed.includes(line.file) ? 'visit' : 'match';

  return moveTo({ ...model, at }, act, line.file);
};

/** Wrap in either direction and open the file. Stop on stale results or a hidden match. */
const goToMatch = <
  M extends Narrowed &
    Reading & {
      listed: readonly number[];
      recent: readonly number[];
      openMatches: readonly number[];
    },
>(
  model: M,
  at: number,
) => {
  const lines = model.found?.lines ?? [];
  const total = countMatches(lines);

  if (total === 0 || model.found?.outdated === true) {
    return model;
  }

  const shown = showMatch(model, (at + total) % total);
  const { selected } = shown;

  if (!model.listed.includes(selected)) {
    return model;
  }

  const openMatches = model.openMatches.includes(selected)
    ? model.openMatches
    : [...model.openMatches, selected];

  return { ...shown, openMatches, recent: recentAfter(model, selected) };
};

const goToFirst = <M extends Narrowed & Reading & { listed: readonly number[] }>(model: M) => {
  const [first] = model.listed;

  return first === undefined || model.listed.includes(model.selected)
    ? model
    : moveTo(model, 'visit', first);
};

/** Lets the reader stay in a file that is still listed, or goes on to the one after it. */
const goToNearest = <M extends Parameters<typeof select>[0] & Reading>(model: M) => {
  const { sorted, order, listed, selected } = model;
  const isListed = new Set(listed);

  if (isListed.has(selected)) {
    return model;
  }

  // A file that is done is last in the tree, so go on from where it was.
  const files = doneIn(model).has(selected) ? sorted : order;
  const after = files.slice(files.indexOf(selected)).find((index) => isListed.has(index));
  const near = after ?? listed.at(-1);

  return near === undefined ? model : moveTo(model, 'visit', near);
};

/**
 * Shows a file when each shows alone, also after the current one left the list. One file selected is
 * then the same as going to it, so the selection ends.
 */
const settle = <M extends Parameters<typeof select>[0] & Reading>(model: M) => {
  if (!model.choices.oneFile) {
    return model;
  }

  const alone = fileAlone(model);

  if (alone === undefined) {
    return showsCurrent(model) ? goToNearest(model) : model;
  }

  const freed = select(model, []);
  const isAway = alone !== model.selected && freed.listed.includes(alone);

  return isAway ? moveTo(freed, 'visit', alone) : goToNearest(freed);
};

/** Goes to a file that is still listed. With the last one viewed and hidden, nothing is. */
const goOn = <M extends Reading & { listed: readonly number[] }>(
  model: M,
  act: 'pick' | 'visit',
  index: number,
) => (model.listed.includes(index) ? moveTo(model, act, index) : model);

/** Stays with the file on screen while it is listed, and goes to the first one otherwise. */
const goToListed = <M extends Reading & { listed: readonly number[] }>(
  before: Pick<M, 'listed' | 'selected'>,
  model: M,
) => {
  const { listed, selected } = model;
  const isListed = listed.includes(selected);

  if (isListed && before.listed.includes(selected)) {
    return model;
  }

  const next = isListed ? selected : listed[0];

  return next === undefined ? model : goOn(model, 'visit', next);
};

/** Goes from a done file back to where the reader was, or to the nearest file that is left. */
const leaveVisit = <
  M extends Parameters<typeof goToNearest>[0] & { readonly recent: readonly number[] },
>(
  model: M,
) => {
  const left = narrow(model, { pinned: undefined });
  const isListed = new Set(left.listed);
  const before = model.recent.find((index) => isListed.has(index));

  return before === undefined ? goToNearest(left) : moveTo(left, 'visit', before);
};

const stepChange = <M extends { sequence: number }>(model: M, direction: 1 | -1) => ({
  ...model,
  act: 'step' as const,
  target: direction,
  sequence: model.sequence + 1,
});

const stepFile = <M extends Parameters<typeof leaveVisit>[0]>(
  model: M,
  distance: number,
  act: 'visit' | 'first' | 'last' = 'visit',
) => {
  if (model.visiting !== undefined) {
    return leaveVisit(model);
  }

  const files = reachable(model);
  const next = files[files.indexOf(model.selected) + distance];

  return next === undefined ? model : moveTo(giveWay(model, next), act, next);
};

type Steps = Parameters<typeof leaveVisit>[0];

/** Whether a step goes between Review and Files. A search also has files from Done to go to. */
const leavesList = (model: Steps, { from, direction }: Pause) => {
  const files = reachable(model);
  const next = files[files.indexOf(from) + direction];
  const done = doneIn(model);

  if (next === undefined || done.has(from) || done.has(next)) {
    return false;
  }

  return model.visiting === undefined && isWaiting(model, next) !== isWaiting(model, from);
};

/** Where the reader stopped at the end of a list, while they are still there. */
const pauseIn = (
  model: Steps & { readonly paused: (Pause & { sequence: number }) | undefined },
) => {
  const { paused, selected, sequence } = model;
  const isHere = paused?.from === selected && paused.sequence === sequence;

  return isHere && leavesList(model, paused) ? paused : undefined;
};

const describePause = ({ direction }: Pause) =>
  direction === 1
    ? { place: 'End of Review', next: 'Files', keys: keysOf(commands.nextFile) }
    : { place: 'Start of Files', next: 'Review', keys: keysOf(commands.previousFile) };

const PresentedReview = Schema.Struct({
  ...Review.fields,
  files: Schema.Array(
    Schema.Struct({
      ...Review.fields.files.value.fields,
      group: Schema.String,
      kind: Schema.String,
      label: Schema.String,
      note: Schema.optionalKey(Schema.String),
      closed: Schema.optionalKey(Schema.Boolean),
    }),
  ),
});

/** What the reader marked, and which files moved. */
const changesToSave = {
  marks: Schema.Array(Mark),
  places: Schema.optionalKey(Schema.Array(Placed)),
};

const Load = Schema.Struct({
  /** It waits until every mark is saved, so that the newer version has them. */
  step: Schema.Literals(['none', 'waiting', 'reading']),
  /** The version last asked for. */
  version: Schema.Int,
});

export const ReviewMessage = UiSchema.TaggedEnum({
  LoadedReview: {
    review: Review,
    marks: Marks,
    comments: Comments,
    choices: Choices,
    repositories: Schema.Array(Repository),
    problem: Schema.optionalKey(Schema.String),
  },
  FailedReview: { message: Schema.String },
  RequestedLoad: {},
  ClickedLoad: {},
  LookedAgain: { version: Schema.Int, found: FoundChanges },
  TurnedVisible: { visible: Schema.Boolean },
  LoadedAgain: { version: Schema.Int, review: Review, marks: Marks, comments: Comments },
  FailedLoad: { version: Schema.Int, message: Schema.String },
  ClosedLoadProblem: {},
  UsedVersion: {},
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
  PickedFile: { index: Schema.Int },
  TypedQuery: { query: Schema.String },
  PickedMode: { mode: Mode },
  /** `outside` says that the field does not take the focus itself. */
  PressedSearch: {
    again: Schema.Boolean,
    selected: Schema.optionalKey(Schema.String),
    outside: Schema.optionalKey(Schema.Boolean),
  },
  RequestedSearch: {},
  PressedEnter: { back: Schema.Boolean },
  FoundText: { query: Schema.String, found: Found },
  FailedSearch: { query: Schema.String, message: Schema.String },
  ClosedSearchProblem: {},
  ClickedMatch: { row: Schema.Int },
  ToggledMatches: { file: Schema.Int },
  ClearedSearch: {},
  PressedDown: {},
  LeftList: {},
  MovedFocus: {},
  PickedKind: { kind: Schema.String },
  TypedOnly: { patterns: Schema.String },
  ClickedShowAll: {},
  PickedChoices: { changes: ChoiceChanges, restored: Schema.optionalKey(Setting) },
  SavedChoices: { changes: ChoiceChanges },
  FailedSave: { changes: ChoiceChanges, message: Schema.String },
  ClosedProblem: {},
  ClosedFileProblem: {},
  RequestedSettings: { page: Schema.optionalKey(Page), setting: Schema.optionalKey(Setting) },
  OpenedSettings: { page: Schema.optionalKey(Page), setting: Schema.optionalKey(Setting) },
  PickedScope: { scope: Schema.UndefinedOr(Schema.String) },
  ClosedSettings: {},
  FocusedFont: {},
  CheckedFont: { lacksFont: Schema.Boolean },
  FoundFonts: { fonts: Schema.Array(Schema.String) },
  ToggledViewed: { index: Schema.Int },
  /** Without a file, these are about the current one. */
  ToggledReview: { index: Schema.optionalKey(Schema.Int) },
  PutOff: { index: Schema.optionalKey(Schema.Int) },
  PickedClear: {},
  PickedUndo: {},
  /** Put files in a list. In Review they go before a file, or else last. */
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
  },
  PickedLines: {},
  SavedMarks: { ...changesToSave },
  FailedMarks: { ...changesToSave, message: Schema.String },
  ClosedMarksProblem: {},
  /** Asked for in a menu, which gives the focus back first. */
  RequestedComment: {},
  PressedComment: {},
  ChangedComment: { comment: ShownComment },
  DroppedComment: { comment: ShownComment },
  PressedUndoDelete: {},
  ClosedDeleted: {},
  SavedComments: {},
  FailedComments: { comments: Schema.Array(Comment), message: Schema.String },
  ClosedCommentsProblem: {},
  PressedNextChange: {},
  PressedPreviousChange: {},
  PassedChanges: { index: Schema.Int, direction: Schema.Literals([1, -1]) },
  ReachedChange: { index: Schema.Int, line: Schema.Int, removed: Schema.Boolean },
  PressedNextFile: {},
  PressedPreviousFile: {},
  ToggledFile: { index: Schema.Int },
  TurnedWhole: { index: Schema.Int },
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
  OfferedCopy: { available: Schema.Boolean },
  ChangedClosed: { closed: Schema.Array(Schema.Int) },
  ChangedShown: {
    files: Schema.Array(Schema.Struct({ index: Schema.Int, shown: Shown, opened: LineRanges })),
  },
  ChangedLayout: { layout: DrawnLayout },
  FailedCopy: {},
  CompletedNotice: {},
  LeftSidebar: {},
  FocusedDiff: {},
});

const explain = (error: unknown) =>
  error instanceof ReviewError ? error.message : 'Cannot reach the review host. Restart Lagotto.';

export class ReadReview extends Command.Service<ReadReview>()('lagotto/ui/ReadReview', {
  args: {},
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const connections = yield* Connections;

      return () =>
        connections
          .open(0, (client) =>
            // The host knows the repository, which some choices belong to, once it has read the
            // review.
            Effect.all([client.readReview(), client.readChoices()]).pipe(
              Effect.timeout('30 seconds'),
            ),
          )
          .pipe(
            Effect.tap(() => connections.use(0)),
            Effect.match({
              onSuccess: ([opened, saved]) => ReviewMessage.LoadedReview({ ...opened, ...saved }),
              onFailure: (error) => ReviewMessage.FailedReview({ message: explain(error) }),
            }),
          );
    }),
  );
}

/** A new comment is only known once it has text, and a load would take it away until then. */
const waitForComment = Effect.sync(isStartingComment).pipe(
  Effect.repeat({ while: (isStarting) => isStarting, schedule: Schedule.spaced('100 millis') }),
);

/** Reads the review as it is now, while the one on screen stays in use. */
export class ReadAgain extends Command.Service<ReadAgain>()('lagotto/ui/ReadAgain', {
  args: { version: Schema.Int },
  success: ReviewMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const connections = yield* Connections;

      return ({ version }) =>
        connections
          .open(version, (client) => client.readReview().pipe(Effect.timeout('30 seconds')))
          .pipe(
            Effect.tap(() => waitForComment),
            Effect.match({
              onSuccess: (opened) => ReviewMessage.LoadedAgain({ version, ...opened }),
              onFailure: (error) => ReviewMessage.FailedLoad({ version, message: explain(error) }),
            }),
          );
    }),
  );
}

/** Lets everything after it read the version on screen. */
export class UseVersion extends Command.Service<UseVersion>()('lagotto/ui/UseVersion', {
  args: { version: Schema.Int },
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const connections = yield* Connections;

      return ({ version }) => Effect.as(connections.use(version), ReviewMessage.UsedVersion());
    }),
  );
}

export class SaveChoices extends Command.Service<SaveChoices>()('lagotto/ui/SaveChoices', {
  args: { changes: ChoiceChanges },
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { current } = yield* Connections;

      return ({ changes }) =>
        Effect.flatMap(current, (client) => client.saveChoices({ changes })).pipe(
          Effect.timeout('30 seconds'),
          Effect.match({
            onSuccess: () => ReviewMessage.SavedChoices({ changes }),
            onFailure: (error) => ReviewMessage.FailedSave({ changes, message: explain(error) }),
          }),
        );
    }),
  );
}

export class SaveMarks extends Command.Service<SaveMarks>()('lagotto/ui/SaveMarks', {
  args: changesToSave,
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { current } = yield* Connections;

      return (changes) =>
        Effect.flatMap(current, (client) => client.saveMarks(changes)).pipe(
          Effect.timeout('30 seconds'),
          Effect.match({
            onSuccess: () => ReviewMessage.SavedMarks(changes),
            onFailure: (error) =>
              ReviewMessage.FailedMarks({ ...changes, message: explain(error) }),
          }),
        );
    }),
  );
}

export class OpenInEditor extends Command.Service<OpenInEditor>()('lagotto/ui/OpenInEditor', {
  args: FileLine.fields,
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { current } = yield* Connections;

      return ({ index, line }) =>
        Effect.flatMap(current, (client) => client.openInEditor({ index, line })).pipe(
          Effect.timeout('30 seconds'),
          Effect.match({
            onSuccess: () => ReviewMessage.OpenedEditor(),
            onFailure: (error) => ReviewMessage.FailedEditor({ message: explain(error) }),
          }),
        );
    }),
  );
}

export class SaveComments extends Command.Service<SaveComments>()('lagotto/ui/SaveComments', {
  args: { comments: Schema.Array(Comment) },
  success: ReviewMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { current } = yield* Connections;

      return ({ comments }) =>
        Effect.flatMap(current, (client) => client.saveComments({ comments })).pipe(
          Effect.timeout('30 seconds'),
          Effect.match({
            onSuccess: () => ReviewMessage.SavedComments(),
            onFailure: (error) =>
              ReviewMessage.FailedComments({ comments, message: explain(error) }),
          }),
        );
    }),
  );
}

export class SearchText extends Command.Service<SearchText>()('lagotto/ui/SearchText', {
  args: { query: Schema.String, ...SearchedFiles.fields },
  success: ReviewMessage,
  mode: 'switch',
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { current } = yield* Connections;

      return ({ query, ...where }) =>
        Effect.flatMap(current, (client) => client.searchText({ query, ...where })).pipe(
          Effect.timeout('30 seconds'),
          Effect.match({
            onSuccess: (found) => ReviewMessage.FoundText({ query, found }),
            onFailure: (error) => ReviewMessage.FailedSearch({ query, message: explain(error) }),
          }),
        );
    }),
  );
}

export const WaitForNotice = Command.make('WaitForNotice', { args: {}, mode: 'switch' }, () =>
  Effect.as(Effect.sleep('4 seconds'), ReviewMessage.CompletedNotice()),
);

/** Moves the focus out of the sidebar as it closes, because a hidden element cannot keep it. */
export const LeaveSidebar = Command.make('LeaveSidebar', { args: {} }, () =>
  Effect.sync(() => {
    if (document.activeElement?.closest('.sidebar')) {
      document.querySelector<HTMLElement>('.sidebarButton')?.focus({ preventScroll: true });
    }

    return ReviewMessage.LeftSidebar();
  }),
);

const choose = <M extends { choices: typeof Choices.Type; unsaved: typeof ChoiceChanges.Type }>(
  model: M,
  changes: typeof ChoiceChanges.Type,
) => ({
  chosen: { ...model, choices: applyChanges(model.choices, changes), unsaved: {} },
  save: SaveChoices.make({ changes: applyChanges(model.unsaved, changes) }),
});

/** What is wrong with the editor is about the command before the change. */
const tryAgain = <M extends { editorProblem: string | undefined }>(
  model: M,
  { editor }: typeof ChoiceChanges.Type,
) => (editor === undefined ? model : { ...model, editorProblem: undefined });

const searchesFor = (model: Searched) => {
  const { query, opened } = model;

  if (!isTextSearch(model)) {
    return [];
  }

  const { files, hidden } = searchedIn(model);
  const quiet = [...files, ...hidden].filter((index) => isQuiet(model, index));

  return [SearchText.make({ query, files, hidden, opened, quiet })];
};

/** A text search covers only the selected files, so it starts again when those change. */
const searchesAfter = (before: Pick<Narrowed, 'selection'>, model: Searched) =>
  model.selection === before.selection ? [] : searchesFor(model);

const hasSame = (some: readonly number[], others: readonly number[]) => {
  const known = new Set(others);

  return some.length === others.length && some.every((index) => known.has(index));
};

/**
 * Lists the files again after some moved. A file that was just viewed leaves the diff. Shift selects
 * from the current file then, because a range from the old place would run across the lists.
 */
const rearrange = <M extends Searched & { readonly anchor: readonly number[] }>(
  before: Pick<Narrowed, 'viewed' | 'queue' | 'cleared'>,
  turned: M,
) => {
  const { viewed, queue, cleared, pinned } = turned;
  const isPlaced = queue === before.queue && cleared === before.cleared;

  if (isPlaced && hasSame(viewed, before.viewed)) {
    return { left: turned, searches: [] };
  }

  // Marking a cleared file as viewed finishes it too, although it is in Done already.
  const isViewed = viewed.some((index) => index === pinned && !before.viewed.includes(index));
  const wasCleared = before.cleared.some((file) => file.index === pinned && !file.changed);
  const isCleared = cleared.some((file) => file.index === pinned && !file.changed) && !wasCleared;

  const kept = isViewed || isCleared ? undefined : pinned;
  const left = narrow({ ...turned, anchor: [] }, { pinned: kept });

  return { left, searches: searchesFor(left) };
};

/** Goes on from a file that was marked or moved. Without one to go to, the reader stays. */
const goAfter = <M extends Parameters<typeof leaveVisit>[0] & Searched>(
  before: M,
  turned: M,
  { act, from, to }: { act: 'pick' | 'visit'; from: number; to: number | undefined },
) => {
  if (before.visiting === from) {
    const { left, searches } = rearrange(before, turned);

    if (left.visiting === from) {
      return { moved: left, searches };
    }

    if (doneIn(left).has(from)) {
      return { moved: leaveVisit(left), searches };
    }

    // Within a file, the diff goes to the next change itself.
    return { moved: to === undefined ? left : goOn(left, 'visit', from), searches };
  }

  const isShown = shownFiles(before).includes(from);
  const followed = isShown && to !== undefined ? giveWay(turned, to) : turned;
  const { left, searches } = rearrange(before, followed);
  const gone = isShown && to !== undefined ? goOn(left, act, to) : left;
  const moved = settle(gone);

  return { moved, searches: followed === turned ? searches : searchesFor(moved) };
};

/** A version that is being read can lack what is saved now, so it is read again after. */
const readAfterSave = (load: typeof Load.Type): typeof Load.Type =>
  load.step === 'reading' ? { ...load, step: 'waiting' } : load;

/** Saves marks and moves, together with the moves that could not be saved before. */
const saveChanges = <
  M extends Pick<Narrowed, 'queue' | 'cleared'> & {
    readonly load: typeof Load.Type;
    readonly saves: number;
    readonly unsavedPlaces: readonly number[];
    readonly unsavedWaited: readonly number[];
  },
>(
  model: M,
  marks: readonly (typeof Mark.Type)[],
  moved: readonly number[] = [],
  { waited = [], ...how }: Parameters<typeof placesOf>[2] = {},
) => {
  const places = placesOf(model, [...model.unsavedPlaces, ...moved], {
    ...how,
    waited: [...model.unsavedWaited, ...waited],
  });

  const save = SaveMarks.make({ marks, ...(places.length > 0 ? { places } : {}) });

  const counted = { ...model, saves: model.saves + 1, load: readAfterSave(model.load) };

  // Only the last thing that the reader did can be undone.
  return { saving: { ...counted, unsavedPlaces: [], unsavedWaited: [], undoable: [] }, save };
};

/** The files that a hotkey is about, when that is more than the current one. */
const manyIn = ({
  selection,
  pointed,
}: Pick<Narrowed, 'selection'> & { readonly pointed: readonly number[] | undefined }) =>
  selection.length > 1 ? selection : pointed;

/** A screen reader only tells what is new, so the same words need a difference that nobody sees. */
const sayAgain = (words: string, said: string) => (words === said ? words + '\u00A0' : words);

/** Stays at the end of a list and says so, unless the reader pressed the same key there before. */
const pauseBefore = <M extends Parameters<typeof pauseIn>[0] & { readonly reached: string }>(
  model: M,
  direction: Pause['direction'],
) => {
  const step = { from: model.selected, direction };

  if (!leavesList(model, step) || pauseIn(model)?.direction === direction) {
    return undefined;
  }

  const { place, next, keys } = describePause(step);
  const words = place + '. Press ' + keys.join(' ') + ' again for ' + next + '.';

  return {
    ...model,
    paused: { ...step, sequence: model.sequence },
    reached: sayAgain(words, model.reached),
  };
};

/** Puts files in a list together. The selection ends there, and the reader stays if they can. */
const moveTogether = <
  M extends Parameters<typeof saveChanges>[0] &
    Parameters<typeof leaveVisit>[0] &
    Parameters<typeof moveFiles>[0] &
    Searched & { readonly undoable: readonly number[]; readonly reached: string },
>(
  model: M,
  { files, ...place }: { readonly files: readonly number[] } & Parameters<typeof moveFiles>[2],
) => {
  const picked = new Set(files);
  const inOrder = model.order.filter((index) => picked.has(index));
  const { model: turned, marks, moved } = moveFiles(model, inOrder, place);

  if (moved.length === 0) {
    return { next: model, sends: [] };
  }

  const isMany = model.selection.length > 1 && model.selection.some((index) => picked.has(index));
  const freed: M = isMany ? select(turned, []) : turned;
  const { left, searches } = rearrange(model, freed);
  const { visiting } = model;
  const isBack = visiting !== undefined && !doneIn(left).has(visiting);
  const near: M = isBack ? goOn(left, 'visit', visiting) : goToNearest(left);
  // Also those in Review that a filter hides.
  const waited = moved.filter((index) => isWaiting(model, index));
  const { saving, save } = saveChanges(settle(near), marks, moved, { waited });
  const undoable = place.to === 'done' ? moved : [];

  // The eye sees where a file lands, and a screen reader has to hear it.
  const at = saving.waiting.indexOf(moved[0] ?? -1) + 1;
  const where = at + ' of ' + saving.waiting.length + ' in Review';
  const reached = at > 0 ? sayAgain(where, model.reached) : model.reached;

  return {
    next: { ...saving, undoable, queueBefore: model.queue, reached },
    sends: [...searches, save],
  };
};

/** Puts several files in Review off, in their order. */
const putOffTogether = <M extends Parameters<typeof moveTogether>[0]>(
  model: M,
  files: readonly number[],
) => {
  const picked = new Set(files);
  const waiting = model.waiting.filter((index) => picked.has(index));

  if (waiting.length === 0 || waiting.length === model.waiting.length) {
    return { next: model, sends: [] };
  }

  const others = model.queue.filter(({ index }) => !waiting.includes(index));
  const queue = [...others, ...waiting.map((index) => ({ index, off: true }))];
  const isSelected = model.selection.some((index) => picked.has(index));
  const turned = { ...model, queue };
  const freed: M = isSelected ? select(turned, []) : turned;
  const { left, searches } = rearrange(model, freed);
  const { model: near, marks } = withUnsaved(settle(goToNearest(left)), []);
  const { saving, save } = saveChanges(near, marks, waiting);

  return { next: saving, sends: [...searches, save] };
};

const nextFrame = Effect.callback<number>((resume) => {
  const frame = requestAnimationFrame((time) => {
    resume(Effect.succeed(time));
  });

  return Effect.sync(() => {
    cancelAnimationFrame(frame);
  });
});

/** Lets the reader go on in the diff, once the closed dialog has given the focus back elsewhere. */
export const FocusDiff = Command.make('FocusDiff', { args: {} }, () =>
  Effect.map(nextFrame, () => {
    document.querySelector<HTMLElement>('.diff')?.focus({ preventScroll: true });

    return ReviewMessage.FocusedDiff();
  }),
);

const focusFirst = (selector: string) => {
  const place = document.querySelector<HTMLElement>(selector);

  // The button that clears files can be focused too, so ask for a row.
  const row = place?.shadowRoot?.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]');

  (row ?? place)?.focus();

  return ReviewMessage.MovedFocus();
};

const FocusList = Command.make('FocusList', { args: {} }, () =>
  Effect.sync(() => focusFirst('.matchList [tabindex="0"], .fileTree > :first-child')),
);

export const FocusSearch = Command.make('FocusSearch', { args: {} }, () =>
  Effect.sync(() => focusFirst('.searchQuery')),
);

/** What the reader typed in the search field stays when they come from there. */
export const ReadSelected = Command.make('ReadSelected', { args: {} }, () =>
  Effect.map(nextFrame, () => {
    const fromField = document.activeElement?.matches('.searchQuery') === true;
    const selected = fromField ? '' : selectedLine();

    return ReviewMessage.PressedSearch({ again: false, selected, outside: true });
  }),
);

/** Goes to the search field, once the sidebar shows and the closed menu has let go of the focus. */
export const EnterSearch = Command.make('EnterSearch', { args: {} }, () =>
  Effect.map(nextFrame, () => {
    const moved = focusFirst('.searchQuery');

    document.querySelector<HTMLInputElement>('.searchQuery')?.select();

    return moved;
  }),
);

/**
 * Goes to a setting that was asked for, or from the button that put it back, which is gone then.
 * Settings takes the focus when it opens, so wait until it has.
 */
export const FocusSetting = Command.make(
  'FocusSetting',
  { args: { setting: Setting } },
  ({ setting }) => Effect.map(nextFrame, () => focusFirst('#' + controlOf(setting))),
);

export const CheckFont = Command.make(
  'CheckFont',
  { args: { font: Schema.String }, mode: 'switch' },
  ({ font }) => Effect.sync(() => ReviewMessage.CheckedFont({ lacksFont: !isUsable(font) })),
);

const checkFont = (font: string | undefined) =>
  font === undefined ? [] : [CheckFont.make({ font })];

/** Wait for focus on the font field because the browser may ask for permission. */
export const ReadFonts = Command.make('ReadFonts', { args: {} }, () =>
  Effect.map(Effect.promise(readFonts), (fonts) => ReviewMessage.FoundFonts({ fonts })),
);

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
  load: ReviewMessage.RequestedLoad(),
  copy: ReviewMessage.CopiedSelection(),
};

/** Saves what changed, unless a save is under way that goes on with it. */
const saveComments = <M extends Commented & { readonly load: typeof Load.Type }>(changed: M) => {
  const { model, saves } = startSave({ ...changed, load: readAfterSave(changed.load) });

  return { model, saving: saves.map((comments) => SaveComments.make({ comments })) };
};

const turnSidebar = (open: boolean) => ReviewMessage.PickedChoices({ changes: { sidebar: open } });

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

const describeGone = (path: string, hasComments: boolean) =>
  path + ' is no longer in the diff.' + (hasComments ? ' Its comments come back with it.' : '');

const drawAlerts = (
  h: Html.H<typeof ReviewMessage.Type>,
  {
    problem,
    fileProblem,
    marksProblem,
    commentsProblem,
    deletedComments,
    searchProblem,
    editorProblem,
    loadProblem,
    gone,
    copyFailed,
  }: Pick<Commented, 'commentsProblem' | 'deletedComments'> & {
    problem: string | undefined;
    fileProblem: string | undefined;
    marksProblem: string | undefined;
    searchProblem: string | undefined;
    editorProblem: string | undefined;
    loadProblem: string | undefined;
    gone: string | undefined;
    copyFailed: boolean;
  },
) => {
  const drawProblem = (text: string | undefined, close: typeof ReviewMessage.Type) =>
    text === undefined
      ? null
      : h.div
          .class('alert')
          .children(
            h.p.attr('role', 'alert').children(text),
            button(h, 'small', close).children('Close'),
          );

  const wrong = drawProblem(problem, ReviewMessage.ClosedProblem());
  const wrongFile = drawProblem(fileProblem, ReviewMessage.ClosedFileProblem());
  const wrongMarks = drawProblem(marksProblem, ReviewMessage.ClosedMarksProblem());
  const wrongComments = drawProblem(commentsProblem, ReviewMessage.ClosedCommentsProblem());
  const wrongSearch = drawProblem(searchProblem, ReviewMessage.ClosedSearchProblem());

  const wrongEditor = drawProblem(editorProblem, ReviewMessage.ClosedEditorProblem());

  const failedLoad = drawProblem(loadProblem, ReviewMessage.ClosedLoadProblem());

  const goneFile = gone === undefined ? null : h.p.class('alert', 'calm').children(gone);

  const copyFailure = copyFailed
    ? h.p.class('alert').attr('role', 'alert').children('Could not copy')
    : null;

  const deleted = drawDeleted(
    h,
    { deletedComments },
    { undo: ReviewMessage.PressedUndoDelete(), close: ReviewMessage.ClosedDeleted() },
  );

  const saving = [wrong, wrongFile, wrongMarks, wrongComments];
  const problems = [...saving, wrongSearch, wrongEditor, failedLoad];

  return h.div.class('alerts').children(...problems, deleted, copyFailure, goneFile);
};

const searchIn = ({ found, at }: Pick<Narrowed, 'found'> & { at: number }) => {
  const place = found && matchAt(found.lines, at);

  return place ? { search: { query: found.query, lines: found.lines, ...place } } : {};
};

const isNarrowed = (model: Narrowed & { readonly hidden: readonly number[] }) =>
  isSearching(model) || model.hidden.length > 0 || model.selection.length > 0;

/** The files to go to without leaving a search or the filter. */
const offered = ({
  selection,
  rows,
  matching,
}: Pick<Narrowed & Left, 'selection' | 'rows' | 'matching'>) =>
  selection.length > 0 ? rows : matching;

/** Shows more files. The selection goes first, because the filter can be saved. */
const showAll = ({ selection }: Pick<Narrowed, 'selection'>) =>
  selection.length > 0 ? ReviewMessage.ClearedSelection() : ReviewMessage.ClickedShowAll();

/** Looks like the selected rows, so that the two read as one thing. */
const drawSelection = (
  h: Html.H<typeof ReviewMessage.Type>,
  { selection, query, visiting }: Pick<Narrowed & Left, 'selection' | 'query' | 'visiting'>,
) => {
  if (selection.length === 0 && visiting === undefined) {
    return null;
  }

  // During a search, Escape clears that first.
  const keys = query === '' ? ['Esc'] : undefined;
  const isVisit = visiting !== undefined;
  const name = isVisit ? 'Back to the review' : 'Clear selection';

  const words = isVisit
    ? 'Showing 1 file from Done'
    : plural(selection.length, 'file') + ' selected';

  return h.div.class('selectionBar').children(
    words,
    button(h, 'icon', ReviewMessage.ClickedClearSelection())
      .attr('aria-label', name)
      .attrs(tip(name, undefined, keys))
      .children(drawIcon(h, icons.clear)),
  );
};

const drawShowAll = (
  h: Html.H<typeof ReviewMessage.Type>,
  model: Parameters<typeof describeSearch>[0],
) => {
  const hidden = model.hidden.length;
  const showAllFiles = button(h, 'small', ReviewMessage.ClickedShowAll()).children('Show all');

  if (hidden > 0) {
    const words = describeHidden(hidden, model.review.files.length, model.hiddenBy);

    return h.p.class('filesHidden').children(words, showAllFiles);
  }

  return isSearching(model) && model.selection.length === 0 ? showAllFiles : null;
};

const describeCleared = ({ length }: readonly number[]) => plural(length, 'file') + ' cleared';

const drawUndo = (
  h: Html.H<typeof ReviewMessage.Type>,
  { undoable }: { readonly undoable: readonly number[] },
) => {
  if (undoable.length === 0) {
    return null;
  }

  const undo = button(h, 'small', ReviewMessage.PickedUndo())
    .attr('aria-label', clearNames.undo)
    .children('Undo');

  return h.div
    .class('justCleared')
    .children(h.p.class('filesHidden').children(describeCleared(undoable), undo));
};

/**
 * What the closed sidebar cannot say. A repository must not hide a file in silence, and clearing from
 * the command menu can be undone here.
 */
const drawHiddenBelow = (
  h: Html.H<typeof ReviewMessage.Type>,
  model: Parameters<typeof drawShowAll>[1] &
    Parameters<typeof drawUndo>[1] & { readonly choices: { readonly sidebar: boolean } },
) => {
  const isHiding = describeOutside(model.hiddenBy) !== undefined;

  const isUseful = isHiding || model.undoable.length > 0;
  const hidden = isHiding ? drawShowAll(h, model) : null;

  return model.choices.sidebar || !isUseful
    ? null
    : h.footer.class('hiddenBelow').children(hidden, drawUndo(h, model));
};

/** Says that a list ends here. A screen reader hears it with the changes that it reaches. */
const drawPause = (h: Html.H<typeof ReviewMessage.Type>, model: Parameters<typeof pauseIn>[0]) => {
  const paused = pauseIn(model);

  if (!paused) {
    return null;
  }

  const { place, next, keys } = describePause(paused);

  return h.p
    .class('listEnd')
    .attr('aria-hidden', 'true')
    .children(h.strong(place), keyHints(h, keys), 'again for ' + next);
};

const drawHeading = (
  h: Html.H<typeof ReviewMessage.Type>,
  {
    review,
    selected,
    listed,
  }: {
    readonly review: typeof PresentedReview.Type;
    readonly selected: number;
    readonly listed: readonly number[];
  },
) => {
  const file = review.files[selected];

  return file && listed.length > 0
    ? h.h2
        .class('detailHeading')
        .children(file.path, h.span(statusNames[file.status] ?? file.status))
    : null;
};

const drawNoMatches = (
  h: Html.H<typeof ReviewMessage.Type>,
  model: Parameters<typeof describeSearch>[0] & { listed: readonly number[] },
) => {
  const { query, found, listed, selection } = model;
  const isSelecting = selection.length > 0;
  // A search by name leaves the selected files alone.
  const isFilter = isSelecting ? !found : !isSearching(model);

  if (listed.length > 0) {
    return null;
  }

  if (isFilter && isSelecting) {
    const all = ReviewMessage.ClickedClearSelection();
    const showEvery = button(h, 'small', all).children('Show all files');

    return h.div.class('notice', 'noMatches').children('Every selected file is hidden.', showEvery);
  }

  if (isFilter) {
    const text = countMatching(model) > 0 ? 'Nothing left to view.' : 'Every file is hidden.';
    const showEvery = button(h, 'small', ReviewMessage.ClickedShowAll()).children('Show all files');

    const action = model.hidden.length > 0 ? showEvery : null;

    return h.div.class('notice', 'noMatches').children(text, action);
  }

  const nothing = found ? 'No matches.' : 'No files match.';

  const clear =
    query === ''
      ? null
      : button(h, 'small', ReviewMessage.ClearedSearch()).children('Clear search');

  return h.div.class('notice', 'noMatches').children(nothing, clear);
};

const drawMatches = (
  h: Html.H<typeof ReviewMessage.Type>,
  {
    review,
    found,
    at,
    openMatches,
  }: Pick<Narrowed, 'review' | 'found'> & {
    at: number;
    openMatches: readonly number[];
  },
) => {
  if (!found) {
    return null;
  }

  const keys = RowKeys({ current: at }).pipe(
    Mount.map((key) => (key === 'left' ? ReviewMessage.LeftList() : ReviewMessage.ClearedSearch())),
  );

  return matchList(h, {
    files: review.files,
    lines: found.lines,
    at,
    open: openMatches,
    turned: (file) => ReviewMessage.ToggledMatches({ file }),
    picked: (row) => ReviewMessage.ClickedMatch({ row }),
  }).onMount(keys);
};

const ReviewModel = Schema.Union([
  Schema.Struct({ state: Schema.Literal('loading') }),
  Schema.Struct({ state: Schema.Literal('failed'), error: Schema.String }),
  Schema.Struct({
    state: Schema.Literal('ready'),
    review: PresentedReview,
    /** Which version of the review is on screen. Loading the changes again makes the next one. */
    version: Schema.Int,
    load: Load,
    loadProblem: Schema.UndefinedOr(Schema.String),
    /** What changed since this version was read, as far as the last look says. */
    newer: Schema.UndefinedOr(FoundChanges),
    /** Whether anybody can see the window. */
    visible: Schema.Boolean,
    /** The file that the reader was in, for a moment after a load without it. */
    gone: Schema.UndefinedOr(Schema.String),
    groups: Schema.Array(Schema.Struct({ name: Schema.String, count: Schema.Int })),
    query: Schema.String,
    mode: Mode,
    kinds: Schema.Array(Schema.String),
    only: Schema.String,
    pinned: Schema.UndefinedOr(Schema.Int),
    selection: Schema.Array(Schema.Int),
    anchor: Schema.Array(Schema.Int),
    found: Schema.UndefinedOr(Answer),
    /** The match the reader is at, among all of them. */
    at: Schema.Int,
    /** The files that show their matches in the list. */
    openMatches: Schema.Array(Schema.Int),
    searchProblem: Schema.UndefinedOr(Schema.String),
    choices: Choices,
    /** Choices that could not be saved. They go with the next save. */
    unsaved: ChoiceChanges,
    /** The files that show their whitespace changes although the others hide them. */
    exposed: Schema.Array(Schema.Int),
    /** What is wrong with the saved choices, until it is fixed or closed. */
    problem: Schema.UndefinedOr(Schema.String),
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
    /** Review as it was before that, which undoing brings back. */
    queueBefore: Schema.Array(Queued),
    /** The files in the folder that the keyboard is on, or nothing when it is elsewhere. */
    pointed: Schema.UndefinedOr(Schema.Array(Schema.Int)),
    /** Files that came with a load, until the reader has been there. */
    updated: Schema.Array(Schema.Int),
    /** Marks that could not be saved. They go with the next save. */
    unsavedMarks: Schema.Array(Mark),
    /** Files whose move to or from Review could not be saved. They go with the next save too. */
    unsavedPlaces: Schema.Array(Schema.Int),
    /** Which of them came out of Review. */
    unsavedWaited: Schema.Array(Schema.Int),
    /** How many saves of marks have no answer yet. */
    saves: Schema.Int,
    /** What is wrong with the saved marks, until it is fixed or closed. */
    marksProblem: Schema.UndefinedOr(Schema.String),
    comments: Schema.Array(ShownComment),
    unsavedComments: Schema.Array(Comment),
    savingComments: Schema.Boolean,
    /** What is wrong with the saved comments, until it is fixed or closed. */
    commentsProblem: Schema.UndefinedOr(Schema.String),
    deletedComments: Schema.Array(ShownComment),
    /** Every file as it is sorted by folder or kind. */
    sorted: Schema.Array(Schema.Int),
    order: Schema.Array(Schema.Int),
    sections: Schema.Array(Section),
    /** The files in Review that the tree or the diff shows, in order. */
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
    /** The places that Show all passes over until the next reload. */
    passed: Schema.Array(Outside),
    /** The repositories that Settings can change, by name. */
    repositories: Schema.Array(Repository),
    settings: Schema.Struct({
      open: Schema.Boolean,
      page: Schema.UndefinedOr(Page),
      /** The Git folder of the repository that the files page is about, or nothing for all. */
      scope: Schema.UndefinedOr(Schema.String),
    }),
    /** Whether the font that the reader wants cannot draw code. */
    lacksFont: Schema.Boolean,
    /** The fonts to suggest, once the reader goes to the field for one. */
    fonts: Schema.Array(Schema.String),
    selected: Schema.Int,
    /** The files last jumped from, the newest first. */
    recent: Schema.Array(Schema.Int),
    act: Schema.Literals([
      'visit',
      'open',
      'pick',
      'file',
      'part',
      'step',
      'first',
      'last',
      'match',
      'toggle',
      'turnWhole',
      'collapseAll',
      'expandAll',
      'copy',
      'comment',
      'locate',
    ]),
    target: Schema.Int,
    sequence: Schema.Int,
    /** The file and line of the change last jumped to, for a screen reader. */
    reached: Schema.String,
    closed: Schema.Array(Schema.Int),
    shown: Schema.Array(Shown),
    /** The hidden code that the reader opened, which a text search goes through too. */
    opened: Schema.Array(OpenedLines),
    folders: Folds,
    foldFolders: Schema.Struct({ closed: Schema.Boolean, sequence: Schema.Int }),
    copyFailed: Schema.Boolean,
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

const openReview = ({
  review,
  marks,
  comments,
  choices,
  repositories,
  problem,
}: Omit<ReturnType<typeof ReviewMessage.LoadedReview>, '_tag'>) => {
  // The diff says which one it draws once it has measured its width.
  const drawn: typeof DrawnLayout.Type = choices.layout === 'unified' ? 'unified' : 'split';
  const files = formatFiles(review, marks);
  const sorted = orderBy(files, choices.grouping);

  const opened = narrow({
    state: 'ready' as const,
    review: { ...review, files },
    version: 0,
    load: { step: 'none' as const, version: 0 },
    loadProblem: undefined,
    newer: undefined,
    visible: true,
    gone: undefined,
    groups: countKinds(files),
    ...noFilter,
    pinned: undefined,
    ...noSelection,
    query: '',
    mode: 'name' as const,
    found: undefined,
    at: 0,
    openMatches: [],
    searchProblem: undefined,
    choices,
    unsaved: {},
    exposed: [],
    problem,
    fileProblem: review.lagottoFile?.problem,
    passed: [],
    repositories,
    settings: { open: false, page: undefined, scope: undefined },
    lacksFont: false,
    fonts: [],
    viewed: marks.viewed,
    parts: marks.parts,
    replaced: [],
    changed: marks.changed,
    queue: marks.queue,
    cleared: marks.cleared,
    undoable: [],
    queueBefore: [],
    pointed: undefined,
    updated: [],
    unsavedMarks: [],
    unsavedPlaces: [],
    unsavedWaited: [],
    saves: 0,
    marksProblem: marks.problem,
    comments: comments.shown,
    unsavedComments: [],
    savingComments: false,
    commentsProblem: comments.problem,
    deletedComments: [],
    sorted,
    selected: 0,
    recent: [],
    act: 'visit' as const,
    target: 0,
    sequence: 0,
    reached: '',
    closed: closedAtFirst(files),
    shown: files.map((file) => shownAtFirst(file, choices)),
    opened: [],
    folders: { open: false, closed: false },
    foldFolders: { closed: false, sequence: 0 },
    copyFailed: false,
    paused: undefined,
    editorProblem: undefined,
    copyable: false,
    drawn,
  });

  const first = opened.listed[0] ?? sorted[0] ?? 0;

  return { ...withLeft(opened), selected: first, target: first };
};

type Ready = Extract<typeof ReviewModel.Type, { state: 'ready' }>;

const refusedLoad =
  'The changes are not loaded, because some of your marks or comments are not saved. Load again to go on without them.';

type Saves = ReturnType<typeof SaveMarks.make | typeof SaveComments.make>;

/** Saves marks, moves and comments that could not be saved before. */
const saveAgain = (model: Ready): { model: Ready; run: Saves[] } => {
  const { model: commented, saving: run } = saveComments(model);

  if (model.unsavedMarks.length === 0 && model.unsavedPlaces.length === 0) {
    return { model: commented, run };
  }

  const { model: known, marks } = withUnsaved(commented, []);
  const { saving, save } = saveChanges(known, marks);

  return { model: saving, run: [...run, save] };
};

/** What to do next for a load: wait for what is being saved, save what failed before, or read. */
const continueLoad = (
  model: Ready,
  skipsUnsaved = false,
): { model: Ready; run: (Saves | ReturnType<typeof ReadAgain.make>)[] } => {
  const { load } = model;
  const isSaving = model.saves > 0 || model.savingComments;
  const unsaved = [model.unsavedMarks, model.unsavedPlaces, model.unsavedComments];
  const isUnsaved = unsaved.some(({ length }) => length > 0);

  if (isSaving) {
    return { model: { ...model, load: { ...load, step: 'waiting' } }, run: [] };
  }

  if (isUnsaved && !skipsUnsaved) {
    return saveAgain({ ...model, load: { ...load, step: 'waiting' } });
  }

  const version = load.version + 1;

  return {
    model: { ...model, load: { step: 'reading', version } },
    run: [ReadAgain.make({ version })],
  };
};

/** Goes on with a load that waited for a save. */
const afterSave = (model: Ready): ReturnType<typeof continueLoad> =>
  model.load.step === 'waiting' ? continueLoad(model) : { model, run: [] };

/** Ends a load that waited for something that could not be saved. */
const refuseLoad = (model: Ready): Ready =>
  model.load.step === 'waiting'
    ? {
        ...model,
        load: { ...model.load, step: 'none' },
        reached: '',
        loadProblem: refusedLoad,
      }
    : model;

const startLoad = (model: Ready): ReturnType<typeof continueLoad> => {
  if (model.load.step !== 'none') {
    return { model, run: [] };
  }

  // A mark can fail each time, such as on a full disk, and must not stop every load.
  const skipsUnsaved = model.loadProblem === refusedLoad;
  const started = { ...model, loadProblem: undefined, reached: 'Loading changes…' };

  return continueLoad(started, skipsUnsaved);
};

/** Closes the files that were closed, but opens one that changed since it was viewed. */
const closeAgain = (
  model: Ready,
  files: ReturnType<typeof formatFiles>,
  marks: typeof Marks.Type,
  same: SameFiles,
) => {
  const wasClosed = new Set(same.allNow(model.closed));
  const wasViewed = new Set(same.allNow(model.viewed));
  const wasChanged = new Set(same.allNow(model.changed));
  const viewed = new Set(marks.viewed);
  const changed = new Set(marks.changed);

  return files.map((file, index) => {
    const lostMark = wasViewed.has(index) && !viewed.has(index);
    const isChanged = changed.has(index) && !wasChanged.has(index);
    const isNewlyChanged = lostMark || isChanged;
    const isNewlyViewed = viewed.has(index) && !wasViewed.has(index);
    const staysClosed = wasClosed.has(index) && !isNewlyChanged;
    const stays = isNewlyViewed || staysClosed;
    const isClosed = same.isKnown(index) ? stays : file.closed === true;

    return { ...Struct.omit(file, ['closed']), ...(isClosed ? { closed: true } : {}) };
  });
};

/** Moves the matches to where their files are now, until the search has run again. */
const moveMatches = ({ found, at }: Pick<Ready, 'found' | 'at'>, { now }: SameFiles) => {
  if (!found) {
    return { found, at };
  }

  const move = (lines: typeof found.lines) =>
    lines.flatMap((line) => {
      const file = now(line.file);

      return file === undefined ? [] : [{ ...line, file }];
    });

  const current = matchAt(found.lines, at);
  const above = move(found.lines.slice(0, current?.row ?? 0));
  const lines = move(found.lines);
  const nth = above.length < lines.length ? (current?.nth ?? 0) : 0;

  return {
    found: outdate({ ...found, lines }),
    at: lines.length === 0 ? 0 : countMatches(above) + nth,
  };
};

/** The file to be in after a load: the same one, or else the closest one that is listed. */
const currentNow = (model: Ready, newer: Pick<Ready, 'listed' | 'sorted'>, same: SameFiles) => {
  const now = stillListed(same, newer.listed);
  const around = model.listed.includes(model.selected) ? model.listed : model.order;
  const near = nearestNow({ now }, around, model.selected) ?? newer.listed[0];

  return near ?? same.now(model.selected) ?? newer.sorted[0] ?? 0;
};

/** The files that are new or have another diff, and those the reader has not been to since a load. */
const findUpdated = (
  model: Ready,
  files: ReturnType<typeof formatFiles>,
  { viewed, changed, cleared }: typeof Marks.Type,
  same: SameFiles,
) => {
  const versions = new Map(
    model.review.files.map(({ version }, index) => [same.now(index), version]),
  );

  const left = new Set(same.allNow(model.updated));
  // One that changed since the reader was done with it says that instead.
  const known = new Set([...viewed, ...changed, ...cleared.map(({ index }) => index)]);

  return files.flatMap(({ version }, index) => {
    const before = versions.get(index);
    const isChanged = before !== undefined && version !== undefined && before !== version;
    const isNewer = !same.isKnown(index) || isChanged;

    const isUpdated = isNewer || left.has(index);

    return isUpdated && !known.has(index) ? [index] : [];
  });
};

/** Shows a newer version of the review and keeps what the reader set, opened and closed. */
const showNewer = (
  model: Ready,
  { version, review, marks, comments }: Omit<ReturnType<typeof ReviewMessage.LoadedAgain>, '_tag'>,
): Ready => {
  const { choices, repositories } = model;

  const current = {
    version,
    load: { step: 'none' as const, version },
    loadProblem: undefined,
    newer: undefined,
  };

  // Another branch is another review. Only what belongs to the window stays.
  if (review.branch !== model.review.branch) {
    const kept = Struct.pick(model, [
      'unsaved',
      'problem',
      'settings',
      'lacksFont',
      'fonts',
      'drawn',
      'visible',
    ]);

    return {
      ...openReview({ review, marks, comments, choices, repositories }),
      ...kept,
      ...current,
      reached: 'Loaded ' + review.branch,
    };
  }

  const formatted = formatFiles(review, marks);
  const same = sameFiles(model.review.files, formatted);
  const files = closeAgain(model, formatted, marks, same);
  const groups = countKinds(files);
  const names = new Set(groups.map(({ name }) => name));
  const path = model.review.files[model.selected]?.path;
  const isGone = path !== undefined && same.now(model.selected) === undefined;
  const fileProblem = review.lagottoFile?.problem;
  const isKnownProblem = fileProblem === model.review.lagottoFile?.problem;

  const shownProblem = isKnownProblem ? model.fileProblem : fileProblem;
  const hasComments = model.comments.some(({ index }) => index === model.selected);
  const gone = isGone ? describeGone(path, hasComments) : undefined;
  const pinned = model.pinned === undefined ? undefined : same.now(model.pinned);
  const reached = gone ?? 'Loaded changes';

  const newer = narrow({
    ...loadComments(model, comments, same.now),
    ...current,
    review: { ...review, files },
    groups,
    kinds: model.kinds.filter((name) => names.has(name)),
    sorted: orderBy(files, choices.grouping),
    pinned,
    pointed: model.pointed && same.allNow(model.pointed),
    paused: undefined,
    selection: same.allNow(model.selection),
    anchor: same.allNow(model.anchor),
    recent: same.allNow(model.recent),
    exposed: same.allNow(model.exposed),
    openMatches: same.allNow(model.openMatches),
    ...moveMatches(model, same),
    viewed: marks.viewed,
    parts: marks.parts,
    changed: marks.changed,
    queue: marks.queue,
    cleared: marks.cleared,
    updated: findUpdated(model, files, marks, same),
    replaced: [],
    undoable: [],
    queueBefore: [],
    unsavedMarks: [],
    unsavedPlaces: [],
    unsavedWaited: [],
    marksProblem: marks.problem,
    fileProblem: shownProblem,
    closed: closedAtFirst(files),
    shown: files.map((file) => shownAtFirst(file, choices)),
    opened: [],
    copyable: false,
    gone,
    reached,
  });

  const selected = currentNow(model, newer, same);

  // The diff finds the place of the reader itself, so it has nothing to go to.
  return { ...settle(withLeft({ ...newer, selected })), sequence: model.sequence };
};

const upToDate: FoundChanges['files'] = [];

/** Another branch is another review, so its files are not newer ones of these. */
const outdatedFiles = (newer: FoundChanges | undefined) =>
  newer === undefined || newer.branch !== undefined ? upToDate : newer.files;

const isSameNews = Schema.toEquivalence(Schema.UndefinedOr(FoundChanges));

const drawBase = (h: Html.H<typeof ReviewMessage.Type>, { review, newer }: Ready) => {
  const base = h.p.class('base');

  return newer?.branch === undefined
    ? base
        .attrs(tip(review.base, 'What the branch is compared with'))
        .children('against ' + review.base)
    : base
        .attr('data-outdated', '')
        .attrs(tip(newer.branch, 'Checked out now'))
        .children('now on ' + newer.branch);
};

/** The button that loads newer changes, in the sidebar or without it. */
const drawLoad = (h: Html.H<typeof ReviewMessage.Type>, { newer, load, choices }: Ready) => {
  if (!newer) {
    return {};
  }

  const isLoading = load.step !== 'none';
  const drawn = loadButton(h, { newer, isLoading, pressed: ReviewMessage.ClickedLoad() });

  return choices.sidebar ? { mark: '', inSidebar: drawn } : { mark: '', alone: drawn };
};

export const ReviewViewNoDeps = Html.component({
  name: 'ReviewView',
  props: Schema.Struct({}),
  model: ReviewModel,
  message: ReviewMessage,
}).make({
  init: (context) => context.set({ state: 'loading' }).run(ReadReview.make({})),
  update: {
    LoadedReview: (context, { _tag, ...loaded }) => context.set(openReview(loaded)),
    FailedReview: (context, { message }) => context.set({ state: 'failed', error: message }),
    RequestedLoad: (context) => {
      const { model } = context;

      if (model.state === 'failed') {
        return context.set({ state: 'loading' }).run(ReadReview.make({}));
      }

      if (model.state !== 'ready') {
        return model;
      }

      const next = startLoad(model);

      return context.set(next.model).run(...next.run);
    },
    LoadedAgain: (context, { _tag, ...newer }) => {
      const { model } = context;

      // A mark since then has asked for another version.
      const isAwaited =
        model.state === 'ready' &&
        model.load.step === 'reading' &&
        model.load.version === newer.version;

      if (!isAwaited) {
        return model;
      }

      const next = showNewer(model, newer);
      const notices = next.gone === undefined ? [] : [WaitForNotice.make({})];

      // Another review is drawn from the start, and takes the focus with it.
      const isOther = newer.review.branch !== model.review.branch;
      const focus = isOther ? [FocusDiff.make({})] : [];

      return context
        .set(next)
        .run(UseVersion.make({ version: newer.version }), ...notices, ...focus);
    },
    UsedVersion: (context) => {
      const { model } = context;

      const searches = model.state === 'ready' ? searchesFor(model) : [];

      return context.set(model).run(...searches);
    },
    ClickedLoad: (context) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const next = startLoad(model);

      // The button goes away with what it says, and the focus must not go with it.
      return context.set(next.model).run(...next.run, FocusDiff.make({}));
    },
    LookedAgain: ({ model }, { version, found }) => {
      if (model.state !== 'ready' || model.version !== version) {
        return model;
      }

      const { newer, reached } = model;

      if (!hasNews(found)) {
        return newer ? { ...model, newer: undefined, reached: '' } : model;
      }

      if (isSameNews(found, newer)) {
        return model;
      }

      const isOther = found.branch !== undefined && found.branch !== newer?.branch;
      const isNew = newer === undefined || isOther;
      const said = isNew ? sayAgain('The review is out of date.', reached) : reached;

      return { ...model, newer: found, reached: said };
    },
    TurnedVisible: ({ model }, { visible }) =>
      model.state === 'ready' ? { ...model, visible } : model,
    FailedLoad: ({ model }, { version, message }) =>
      model.state === 'ready' && model.load.version === version && model.load.step === 'reading'
        ? { ...model, load: { step: 'none', version }, loadProblem: message, reached: '' }
        : model,
    ClosedLoadProblem: ({ model }) =>
      model.state === 'ready' ? { ...model, loadProblem: undefined } : model,
    // The diff can still report the file before, which must not come back in place of the next one.
    ViewedFile: ({ model }, { index }) =>
      model.state === 'ready' && !showsCurrent(model) && model.visiting === undefined
        ? { ...model, selected: index, updated: updatedAfter(model, index) }
        : model,
    PassedEnd: ({ model }, { files }) =>
      model.state === 'ready'
        ? { ...model, updated: model.updated.filter((index) => !files.includes(index)) }
        : model,
    ClickedFile: (context, { index }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const next = { ...openFile(model, index), anchor: [index] };

      return context.set(next).run(...searchesAfter(model, next));
    },
    ToggledFiles: (context, { files }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const turned = turnFiles(model, files);
      const isLess = turned.selection.length < model.selection.length;
      const near = isLess ? goToNearest(turned) : goToFirst(turned);
      const next = settle(near);

      return context.set(next).run(...searchesFor(next));
    },
    ExtendedSelection: (context, { _tag, ...range }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const next = settle(goToFirst(extendTo(model, range)));

      return context.set(next).run(...searchesFor(next));
    },
    PickedOnly: (context, { index }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const next = settle(goToFirst(select({ ...model, anchor: [index] }, [index])));

      return context.set(next).run(...searchesFor(next));
    },
    ClearedSelection: (context) => {
      const { model } = context;

      if (model.state === 'ready' && model.visiting !== undefined) {
        return leaveVisit(model);
      }

      if (model.state !== 'ready' || model.selection.length === 0) {
        return model;
      }

      const next = goToNearest(select(model, []));

      return context.set(next).run(...searchesFor(next));
    },
    ClickedClearSelection: (context) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const isVisit = model.visiting !== undefined;
      const next = isVisit ? leaveVisit(model) : goToNearest(select(model, []));
      // The button is gone then. Escape goes on to clear a search only from its field.
      const focus = model.query === '' ? FocusDiff.make({}) : FocusSearch.make({});

      return context.set(next).run(focus, ...searchesFor(next));
    },
    PickedFile: (context, { index }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const next = openFile(model, index);

      return context.set(next).run(FocusDiff.make({}), ...searchesAfter(model, next));
    },
    PressedNextChange: ({ model }) => (model.state === 'ready' ? stepChange(model, 1) : model),
    PressedPreviousChange: ({ model }) => (model.state === 'ready' ? stepChange(model, -1) : model),
    ReachedChange: ({ model }, { index, line, removed }) => {
      if (model.state !== 'ready') {
        return model;
      }

      const path = model.review.files[index]?.path ?? '';

      const place = removed ? ', removed line ' : ', line ';
      const reached = line > 0 ? path + place + line : path;

      // A screen reader only says a text that differs from the last one.
      return { ...model, reached: sayAgain(reached, model.reached) };
    },
    PassedChanges: (context, { index, direction }) => {
      const { model } = context;

      // Another file can be the current one since the key was pressed.
      if (model.state !== 'ready' || index !== model.selected || onlyShown(model) !== index) {
        return model;
      }

      const act = direction === 1 ? 'first' : 'last';
      const next = stepFile(model, direction, act);

      return context.set(next).run(...searchesAfter(model, next));
    },
    PressedNextFile: (context) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const paused = pauseBefore(model, 1);

      if (paused) {
        return context.set(paused).run(WaitForNotice.make({}));
      }

      const next = stepFile(model, 1);

      return context.set(next).run(...searchesAfter(model, next));
    },
    PressedPreviousFile: (context) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const paused = pauseBefore(model, -1);

      if (paused) {
        return context.set(paused).run(WaitForNotice.make({}));
      }

      const next = stepFile(model, -1);

      return context.set(next).run(...searchesAfter(model, next));
    },
    TypedQuery: (context, { query }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const next = goToFirst(refilter(model, { query }));

      return context.set(next).run(...searchesFor(next));
    },
    PickedMode: (context, { mode }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const next = goToFirst(refilter(model, { mode }));

      return context.set(next).run(...searchesFor(next));
    },
    RequestedSearch: (context) => context.set(context.model).run(ReadSelected.make({})),
    PressedSearch: (context, { again, selected = '', outside = false }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      if (again) {
        const mode = model.mode === 'text' ? 'name' : 'text';
        const switched = goToFirst(refilter(model, { mode }));

        return context.set(switched).run(...searchesFor(switched));
      }

      const isNew = selected !== '';
      const query = isNew ? selected : model.query;
      const starts = isNew || query === '';
      const started = starts ? refilter(model, { query, mode: 'text' }) : model;
      const next = settle(started);
      const entering = outside ? [EnterSearch.make({})] : [];
      const running = [...(isNew ? searchesFor(next) : []), ...entering];

      if (model.choices.sidebar) {
        return context.set(next).run(...running);
      }

      const { chosen, save } = choose(next, { sidebar: true });

      return context.set(chosen).run(...running, save);
    },
    FoundText: ({ model }, { query, found }) => {
      if (model.state !== 'ready' || query !== model.query || !isTextSearch(model)) {
        return model;
      }

      const next = narrow(model, { found: { ...found, query } });
      const kept = keepMatch(model, next);

      if (kept) {
        return settle({ ...next, ...kept, searchProblem: undefined });
      }

      const at = firstMatchFrom(found.lines, model.order, model.selected);
      const openMatches = openAtFirst(found.lines, model.closed);

      // Only going to a match opens its file.
      return showMatch({ ...next, openMatches, searchProblem: undefined }, at, model.closed);
    },
    FailedSearch: ({ model }, { query, message }) =>
      model.state === 'ready' && query === model.query && isTextSearch(model)
        ? { ...settle(narrow(model, { found: undefined })), searchProblem: message }
        : model,
    ClosedSearchProblem: ({ model }) =>
      model.state === 'ready' ? { ...model, searchProblem: undefined } : model,
    PressedEnter: ({ model }, { back }) => {
      if (model.state !== 'ready') {
        return model;
      }

      if (isTextSearch(model)) {
        // A match in a closed file is only seen once the reader goes to it.
        const file = lineAt(model)?.file;
        const isUnseen = file !== undefined && model.closed.includes(file);
        const forward = isUnseen ? 0 : 1;
        const step = back ? -1 : forward;

        // The answer to what is typed now goes to its first match itself.
        return model.found?.query === model.query ? goToMatch(model, model.at + step) : model;
      }

      const first = model.rows[0];

      return model.mode === 'name' && model.query.trim() !== '' && first !== undefined
        ? openFile(model, first)
        : model;
    },
    ClickedMatch: ({ model }, { row }) =>
      model.state === 'ready' && model.found
        ? goToMatch(model, matchIn(model.found.lines, row))
        : model,
    ToggledMatches: ({ model }, { file }) =>
      model.state === 'ready' ? { ...model, openMatches: toggle(model.openMatches, file) } : model,
    ClearedSearch: (context) =>
      context.model.state === 'ready'
        ? context.set(settle(endSearch(context.model))).run(FocusDiff.make({}))
        : context.model,
    PressedDown: (context) => context.set(context.model).run(FocusList.make({})),
    LeftList: (context) => context.set(context.model).run(FocusSearch.make({})),
    MovedFocus: ({ model }) => model,
    PickedKind: (context, { kind }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const next = settle(refilter(model, { kinds: toggle(model.kinds, kind) }));

      return context.set(next).run(...searchesFor(next));
    },
    TypedOnly: (context, { patterns }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const next = settle(refilter(model, { only: patterns }));

      return context.set(next).run(...searchesFor(next));
    },
    ToggledFile: ({ model }, { index }) =>
      model.state === 'ready'
        ? { ...model, act: 'toggle', target: index, sequence: model.sequence + 1 }
        : model,
    TurnedWhole: ({ model }, { index }) =>
      model.state === 'ready'
        ? { ...model, act: 'turnWhole', target: index, sequence: model.sequence + 1 }
        : model,
    FoldedFiles: ({ model }, { closed }) =>
      model.state === 'ready'
        ? { ...model, act: closed ? 'collapseAll' : 'expandAll', sequence: model.sequence + 1 }
        : model,
    FoldedFolders: ({ model }, { closed }) =>
      model.state === 'ready'
        ? { ...model, foldFolders: { closed, sequence: model.foldFolders.sequence + 1 } }
        : model,
    ChangedFolders: ({ model }, { folders }) =>
      model.state === 'ready' ? { ...model, folders } : model,
    PickedEditor: ({ model }, { index }) => {
      // A filter can leave the current file out, and then nobody sees which one would open.
      if (model.state !== 'ready' || (index ?? model.listed[0]) === undefined) {
        return model;
      }

      return { ...model, act: 'locate', target: index ?? -1, sequence: model.sequence + 1 };
    },
    LocatedLine: (context, { index, line }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const file = model.review.files[index];

      if (file?.status === 'D') {
        return { ...model, editorProblem: file.path + ' is deleted, so no editor can open it.' };
      }

      if (editorFault(model.choices.editor) !== undefined) {
        const asked = { page: 'files', setting: 'editor' } as const;

        return context
          .set({ ...model, editorProblem: undefined })
          .run(HtmlCommand.waitForPaint(() => ReviewMessage.OpenedSettings(asked)));
      }

      return context
        .set({ ...model, editorProblem: undefined })
        .run(OpenInEditor.make({ index, line }));
    },
    // It comes a while after the press, and can be about an earlier file than what is wrong now.
    OpenedEditor: ({ model }) => model,
    FailedEditor: ({ model }, { message }) =>
      model.state === 'ready' ? { ...model, editorProblem: message } : model,
    ClosedEditorProblem: ({ model }) =>
      model.state === 'ready' ? { ...model, editorProblem: undefined } : model,
    CopiedSelection: ({ model }) =>
      model.state === 'ready' ? { ...model, act: 'copy', sequence: model.sequence + 1 } : model,
    OfferedCopy: ({ model }, { available }) =>
      model.state === 'ready' ? { ...model, copyable: available } : model,
    ChangedClosed: ({ model }, { closed }) =>
      model.state === 'ready' ? { ...model, closed } : model,
    ChangedShown: (context, { files }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const changed = new Map(files.map((file) => [file.index, file]));
      const before = new Map(model.opened.map(({ index, lines }) => [index, lines]));
      const others = model.opened.filter(({ index }) => !changed.has(index));

      const added = files.flatMap(({ index, opened: lines }) =>
        lines.length > 0 ? [{ index, lines }] : [],
      );

      const shown = model.shown.map((known, index) => {
        const now = changed.get(index);

        return now ? now.shown : known;
      });

      const next = { ...model, shown, opened: [...others, ...added] };

      const isSame = files.every(
        ({ index, opened }) => String(before.get(index) ?? []) === String(opened),
      );

      const searches = isSame ? [] : searchesFor(next);

      return context.set(next).run(...searches);
    },
    ChangedLayout: ({ model }, { layout }) =>
      model.state === 'ready' ? { ...model, drawn: layout } : model,
    FailedCopy: (context) =>
      context.model.state === 'ready'
        ? context.set({ ...context.model, copyFailed: true }).run(WaitForNotice.make({}))
        : context.model,
    CompletedNotice: ({ model }) =>
      model.state === 'ready'
        ? { ...model, copyFailed: false, paused: undefined, gone: undefined }
        : model,
    ToggledViewed: (context, { index }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const { model: turned, marks, below } = turnViewed(model, index, reachable(model));

      const to = below ?? index;
      const { moved, searches } = goAfter(model, turned, { act: 'pick', from: index, to });

      const { saving, save } = saveChanges(moved, marks);

      return context.set(saving).run(...searches, save);
    },
    ToggledWhitespace: (context, { index }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const { exposed } = model;
      const others = exposed.filter((other) => other !== index);
      const turned = exposed.includes(index) ? others : [...others, index];
      const next = withLeft({ ...model, exposed: turned, found: outdate(model.found) });

      return context.set(next).run(...searchesFor(next));
    },
    TurnedFile: (context, { index }) => {
      const { model } = context;

      // Another file can be the current one since the key was pressed.
      if (model.state !== 'ready' || index !== model.selected || !model.listed.includes(index)) {
        return model;
      }

      const { model: turned, marks, next } = turnViewed(model, index, reachable(model));

      const act = next === undefined ? 'pick' : 'visit';
      const to = next ?? index;
      const { moved, searches } = goAfter(model, turned, { act, from: index, to });

      const { saving, save } = saveChanges(moved, marks);

      return context.set(saving).run(...searches, save);
    },
    ToggledReview: (context, { index: picked }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const many = picked === undefined ? manyIn(model) : undefined;

      if (many) {
        const isEvery = many.every((index) => isWaiting(model, index));
        const to = isEvery ? 'files' : 'review';
        // Those in Review keep their place while others join them.
        const files = isEvery ? many : many.filter((index) => !isWaiting(model, index));
        const { next, sends } = moveTogether(model, { files, to });

        return context.set(next).run(...sends);
      }

      const index = picked ?? model.selected;

      if (!model.listed.includes(index) && picked === undefined) {
        return model;
      }

      const { model: turned, marks, next } = turnReview(model, index, reachable(model));
      const to = index === model.selected ? next : undefined;
      const { moved, searches } = goAfter(model, turned, { act: 'visit', from: index, to });
      const { saving, save } = saveChanges(moved, marks, [index]);

      return context.set(saving).run(...searches, save);
    },
    PutOff: (context, { index: picked }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const many = picked === undefined ? manyIn(model) : undefined;

      if (many) {
        const { next, sends } = putOffTogether(model, many);

        return context.set(next).run(...sends);
      }

      const index = picked ?? model.selected;
      const turned = putOff(model, model.waiting, index, reachable(model));

      if (!turned) {
        return model;
      }

      const to = index === model.selected ? turned.next : undefined;

      const { moved, searches } = goAfter(model, turned.model, {
        act: 'visit',
        from: index,
        to,
      });

      const { saving, save } = saveChanges(moved, turned.marks, [index]);

      return context.set(saving).run(...searches, save);
    },
    SkippedFile: (context, { index }) => {
      const { model } = context;

      // Another file can be the current one since the key was pressed.
      if (model.state !== 'ready' || index !== model.selected) {
        return model;
      }

      if (model.visiting === index) {
        return leaveVisit(model);
      }

      const within = { ...model, listed: reachable(model) };
      const next = nextUnviewed(within, index, false);
      const { moved, searches } = goAfter(model, model, { act: 'visit', from: index, to: next });

      return context.set(moved).run(...searches);
    },
    PickedClear: (context) => {
      const { model } = context;
      const indices = model.state === 'ready' ? clearable(model) : [];

      if (model.state !== 'ready' || indices.length === 0) {
        return model;
      }

      const { model: turned, marks } = clearFiles(model, indices);
      const { left, searches } = rearrange(model, turned);
      const { saving, save } = saveChanges(goToListed(model, left), marks, indices);

      const reached = sayAgain(describeCleared(indices), model.reached);

      return context
        .set({ ...saving, undoable: indices, queueBefore: model.queue, reached })
        .run(...searches, save);
    },
    MovedFiles: (context, { files, to, before }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const { next, sends } = moveTogether(model, { files, to, before });

      return context.set(next).run(...sends);
    },
    PutBackCleared: (context) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const { next, sends } = moveTogether(model, { files: returnable(model), to: 'files' });

      return context.set(next).run(...sends);
    },
    FocusedFolder: ({ model }, { files }) =>
      model.state === 'ready' ? { ...model, pointed: files } : model,
    PickedUndo: (context) => {
      const { model } = context;

      if (model.state !== 'ready' || model.undoable.length === 0) {
        return model;
      }

      const { model: turned, marks } = undoClear(
        { ...model, queue: model.queueBefore },
        model.undoable,
      );

      const { left, searches } = rearrange(model, turned);

      const { saving, save } = saveChanges(goToListed(model, left), marks, model.undoable, {
        otherwise: 'uncleared',
      });

      return context.set(saving).run(...searches, save);
    },
    MarkedLines: (context, { picked, viewed, go }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const {
        model: turned,
        marks,
        ...others
      } = turnLines(model, picked, viewed, reachable(model));
      // Within a file, the diff goes to the next change itself.

      const [act, to] = go ? (['visit', others.next] as const) : (['pick', others.below] as const);

      const from = picked.at(-1)?.index ?? -1;
      const { moved, searches } = goAfter(model, turned, { act, from, to });

      const { saving, save } = saveChanges(moved, marks);

      return context.set(saving).run(...searches, save);
    },
    PickedLines: ({ model }) =>
      model.state === 'ready' ? moveTo(model, 'part', model.selected) : model,
    // Only the diff knows whether the reader sees the file, so it turns the mark itself.
    PickedViewed: ({ model }) =>
      model.state === 'ready' && model.pointed === undefined
        ? moveTo(model, 'file', model.selected)
        : model,
    SavedMarks: (context, { marks }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const unsavedMarks = withoutSaved(model.unsavedMarks, marks);
      const isSaved = unsavedMarks.length === 0 && model.unsavedPlaces.length === 0;
      const marksProblem = isSaved ? undefined : model.marksProblem;

      const saves = Math.max(0, model.saves - 1);
      const saved = { ...model, unsavedMarks, marksProblem, saves };

      const next = afterSave(saved);

      return context.set(next.model).run(...next.run);
    },
    FailedMarks: ({ model }, { marks, places = [], message }) => {
      if (model.state !== 'ready') {
        return model;
      }

      const saves = Math.max(0, model.saves - 1);
      const unsavedPlaces = [...model.unsavedPlaces, ...places.map(({ index }) => index)];
      const waited = places.filter((placed) => placed.waited === true);

      const failed = {
        ...model,
        unsavedMarks: withFailed(model, marks),
        unsavedPlaces,
        unsavedWaited: [...model.unsavedWaited, ...waited.map(({ index }) => index)],
        marksProblem: message,
        saves,
      };

      return refuseLoad(failed);
    },
    ClosedMarksProblem: ({ model }) =>
      model.state === 'ready' ? { ...model, marksProblem: undefined } : model,
    RequestedComment: (context) =>
      context
        .set(context.model)
        .run(HtmlCommand.waitForPaint(() => ReviewMessage.PressedComment())),
    PressedComment: ({ model }) =>
      model.state === 'ready' ? moveTo(model, 'comment', model.selected) : model,
    ChangedComment: (context, { comment }) => {
      if (context.model.state !== 'ready') {
        return context.model;
      }

      const { model, saving } = saveComments(changeComment(context.model, comment));

      return context.set(model).run(...saving);
    },
    DroppedComment: (context, { comment }) => {
      if (context.model.state !== 'ready') {
        return context.model;
      }

      const { model, saving } = saveComments(dropComment(context.model, comment));

      return context.set(model).run(...saving);
    },
    PressedUndoDelete: (context) => {
      if (context.model.state !== 'ready') {
        return context.model;
      }

      const { model, saving } = saveComments(undoDelete(context.model));
      // The button is gone then.
      const focus = model.deletedComments.length === 0 ? [FocusDiff.make({})] : [];

      return context.set(model).run(...saving, ...focus);
    },
    ClosedDeleted: (context) =>
      context.model.state === 'ready'
        ? context.set({ ...context.model, deletedComments: [] }).run(FocusDiff.make({}))
        : context.model,
    SavedComments: (context) => {
      if (context.model.state !== 'ready') {
        return context.model;
      }

      const { model, saving } = saveComments(finishSave(context.model));

      const next = afterSave(model);

      return context.set(next.model).run(...saving, ...next.run);
    },
    FailedComments: (context, { comments, message }) => {
      if (context.model.state !== 'ready') {
        return context.model;
      }

      const hasNewer = context.model.unsavedComments.length > 0;
      const failed = failSave(context.model, comments, message);

      // The same text would fail again, so that waits for the next change.
      const { model, saving } = hasNewer
        ? saveComments(failed)
        : { model: refuseLoad(failed), saving: [] };

      return context.set(model).run(...saving);
    },
    ClosedCommentsProblem: ({ model }) =>
      model.state === 'ready' ? { ...model, commentsProblem: undefined } : model,
    PickedChoices: (context, { changes, restored }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const { chosen, save } = choose(model, changes);
      const { grouping, hide, hideEverywhere, hideWhitespace } = changes;
      const isHidden = hide !== undefined || hideEverywhere !== undefined;
      const turned = hideWhitespace === undefined ? chosen : redrawAll(chosen);

      // What the reader types has to show at once, also after Show all.
      const passed = model.passed.filter(
        (place) => place !== 'everywhere' || hideEverywhere === undefined,
      );

      const sorted = grouping === undefined ? model.sorted : orderBy(model.review.files, grouping);

      const isRearranged = grouping !== undefined || isHidden;
      const arrange = isHidden ? refilter : narrow;
      const arranged = isRearranged ? arrange(turned, { sorted, passed }) : turned;
      const next = settle(arranged);

      // The host finds matches in the order of the tree, and in the diff that is drawn.
      const isRedrawn = isRearranged || hideWhitespace !== undefined;
      const searches = isRedrawn ? searchesFor(next) : searchesAfter(model, next);

      const chosenNow = context
        .set(tryAgain(next, changes))
        .run(...searches, ...checkFont(changes.font), save);

      if (restored !== undefined) {
        return chosenNow.run(FocusSetting.make({ setting: restored }));
      }

      return changes.sidebar === false ? chosenNow.run(LeaveSidebar.make({})) : chosenNow;
    },
    SavedChoices: ({ model }, { changes }) => {
      if (model.state !== 'ready') {
        return model;
      }

      const unsaved = withoutChanges(model.unsaved, changes);
      const problem = Struct.keys(unsaved).length === 0 ? undefined : model.problem;

      return { ...model, unsaved, problem };
    },
    FailedSave: ({ model }, { changes, message }) => {
      if (model.state !== 'ready') {
        return model;
      }

      // The reader may have chosen again since, so keep what is chosen now.
      const chosen = Struct.pick(model.choices, Struct.keys(changes));
      const folders = Struct.keys(changes.elsewhere ?? {});

      const elsewhere = changes.elsewhere && {
        elsewhere: Struct.pick(model.choices.elsewhere, folders),
      };

      const unsaved = applyChanges(model.unsaved, { ...chosen, ...elsewhere });

      return { ...model, unsaved, problem: message };
    },
    ClosedProblem: ({ model }) =>
      model.state === 'ready' ? { ...model, problem: undefined } : model,
    ClosedFileProblem: ({ model }) =>
      model.state === 'ready' ? { ...model, fileProblem: undefined } : model,
    // The closed menu gives the focus back first, so that Settings can give it back to the same place.
    RequestedSettings: (context, asked) =>
      context
        .set(context.model)
        .run(HtmlCommand.waitForPaint(() => ReviewMessage.OpenedSettings(asked))),
    OpenedSettings: (context, { page, setting }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const { settings: before, repositories } = model;
      const here = repositories.find(({ current }) => current)?.folder;

      const settings = {
        open: true,
        page: page ?? before.page ?? ('appearance' as const),
        scope: before.open ? before.scope : here,
      };

      const { font } = model.choices;

      const checks = font === '' ? [] : [CheckFont.make({ font })];

      const focus = setting === undefined ? [] : [FocusSetting.make({ setting })];

      return context.set({ ...model, settings }).run(...checks, ...focus);
    },
    PickedScope: ({ model }, { scope }) =>
      model.state === 'ready' ? { ...model, settings: { ...model.settings, scope } } : model,
    FocusedFont: (context) => {
      const { model } = context;
      const isKnown = model.state !== 'ready' || model.fonts.length > 0;

      const reads = isKnown ? [] : [ReadFonts.make({})];

      return context.set(model).run(...reads);
    },
    CheckedFont: ({ model }, { lacksFont }) =>
      model.state === 'ready' ? { ...model, lacksFont } : model,
    FoundFonts: ({ model }, { fonts }) => (model.state === 'ready' ? { ...model, fonts } : model),
    ClosedSettings: ({ model }) =>
      model.state === 'ready' ? { ...model, settings: { ...model.settings, open: false } } : model,
    LeftSidebar: ({ model }) => model,
    FocusedDiff: ({ model }) => model,
    ClickedShowAll: (context) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const { chosen, save } = choose(model, { hide: '' });
      // What hides nothing here can hide files in another branch.
      const isHiding = hidesSome(model);
      const shown = isHiding ? chosen : model;
      const saves = isHiding ? [save] : [];
      // The reader wants to see the matches in the files that are hidden.
      const query = isTextSearch(model) && model.hidden.length > 0 ? model.query : '';
      // A hidden file that was picked shows only until the filter goes.
      const { hidden } = narrow(model, { pinned: undefined });
      const passed = hidden.length > 0 ? Outside.literals : model.passed;
      const next = settle(refilter(shown, { ...noFilter, query, passed }));

      return context.set(next).run(...searchesFor(next), ...saves);
    },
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
    const done = doneIn(model);
    const cleared = done.size - model.viewed.length;
    const isDoneToo = model.updated.some((index) => done.has(index));
    const updated = isDoneToo ? model.updated.filter((index) => !done.has(index)) : model.updated;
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
              PassedEnd: ({ files }) => ReviewMessage.PassedEnd({ files }),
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
              version: model.version,
              files: review.files,
              listed: onScreen,
              viewed: model.viewed,
              parts: model.parts,
              changed: model.changed,
              cleared: model.cleared,
              waiting,
              comments: model.comments,
              newer: outdatedFiles(model.newer),
              updated,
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

    const load = drawLoad(h, model);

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

    // Another branch is another review, so nothing in it goes on from this one.
    return h.main
      .key(review.branch)
      .class('review')
      .attr('data-collapsed', collapsed)
      .attr('data-outdated', load.mark)
      .attr('data-syntax', choices.syntaxTheme)
      .children(
        // One element, so that the button can come and go without drawing the rest again.
        h.div.class('corner').children(showSidebar, load.alone),
        h.aside.class('sidebar').children(
          h.header
            .class('sidebarHeader')
            .children(
              Logo(h, {}),
              h.div
                .class('compared')
                .children(
                  h.h1
                    .class('branch')
                    .attrs(tip(review.branch, 'Current branch'))
                    .attrs(menuFor('branch'))
                    .attr('tabindex', '0')
                    .children(review.branch),
                  drawBase(h, model),
                ),
              load.inSidebar,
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
              updated,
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
          // An open menu is about a file by its number, which another version gives to another file.
          key: String(model.version),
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
    // It also stops the browser from reloading the page.
    const load = hotkey(commands.load, ReviewMessage.RequestedLoad(), { whileModal: true });

    if (model.state !== 'ready') {
      return model.state === 'failed'
        ? [HtmlSubscription.shortcuts(load, { preventDefault: true })]
        : [];
    }

    const { open } = model.settings;
    const canUndo = model.deletedComments.length > 0;

    // A text field undoes its own changes.
    const undo = canUndo
      ? hotkey(commands.undoDelete, ReviewMessage.PressedUndoDelete(), { whileTyping: false })
      : [];

    const turnSettings = open ? ReviewMessage.ClosedSettings() : ReviewMessage.OpenedSettings({});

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

    return [
      ...(visible ? [looks] : []),
      HtmlSubscription.onVisibility((next) => ReviewMessage.TurnedVisible({ visible: next })),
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
          ...load,
          ...hotkey(commands.sidebar, turnSidebar(!model.choices.sidebar)),
          ...hotkey(commands.settings, turnSettings, { whileModal: open }),
        ],
        { preventDefault: true },
      ),
    ];
  },
});

const pages = Layer.effect(
  Pages,
  Effect.gen(function* () {
    const connections = yield* Connections;

    const at = (version: number): PageSource => {
      const client = connections.at(version);

      return {
        read: (index, content) =>
          Effect.flatMap(client, ({ readPage, readBase, readPicture }) => {
            const requests = {
              page: () => readPage({ index }),
              base: () => readBase({ index }),
              before: () => readPicture({ index, side: 'before' }),
              after: () => readPicture({ index, side: 'after' }),
            };

            return requests[content]();
          }).pipe(Effect.timeout('30 seconds')),
        readOldFile: (index) =>
          Effect.flatMap(client, ({ readOldFile }) => readOldFile({ index })).pipe(
            Effect.timeout('30 seconds'),
          ),
        readHidden: (lines) =>
          Effect.flatMap(client, ({ readHidden }) => readHidden(lines)).pipe(
            Effect.timeout('30 seconds'),
          ),
        batchLimit: pageBatchLimit,
        readPages: (indices) =>
          Effect.flatMap(client, ({ readPages }) => readPages({ indices })).pipe(
            Effect.timeout('30 seconds'),
          ),
      };
    };

    return { ...at(0), at };
  }),
);

export const ReviewView = ReviewViewNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ReadReview.layer,
      ReadAgain.layer,
      UseVersion.layer,
      SaveChoices.layer,
      SaveMarks.layer,
      SaveComments.layer,
      OpenInEditor.layer,
      SearchText.layer,
      pages,
    ),
  ),
);
