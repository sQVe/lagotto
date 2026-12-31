import type { Choices } from '../../core/choices/choices.ts';
import { folderOrder } from '../../core/fileGroups.ts';
import { showHidden } from '../../core/hiddenCharacters.ts';
import { unchangedStatus } from '../../core/review.ts';
import type { Marks, Review, ReviewFile } from '../../core/review.ts';
import { closedBeside } from '../beside/beside.ts';
import { confirmedTexts } from '../comments.ts';
import type { FileView, Shown } from '../DiffView/DiffView.ts';
import { hidesCode } from '../DiffView/gaps/gaps.ts';
import { narrow } from '../narrowing.ts';
import { fileAt } from '../readingPlace.ts';
import { unaskedT3 } from '../settingsDialog/drawT3.ts';
import { closedSwitcher } from '../switcher.ts';
import { withLeft } from '../viewed.ts';
import type { DrawnLayout } from '../ViewMenu.ts';
import { EnterStart } from './browser.ts';
import { ReviewDefinition } from './definition.ts';
import type { Ready, PresentedReview, ReviewMessage } from './definition.ts';
import { FindProject, ReadReview } from './host.ts';

type Diff = (typeof PresentedReview.Type)['files'][number];

export const statusNames: Record<string, string> = {
  A: 'Added',
  D: 'Deleted',
  M: 'Modified',
  R: 'Renamed',
  '?': 'Untracked',
  T: 'Type changed',
  [unchangedStatus]: 'Not changed',
};

const groupNames = {
  code: 'Code',
  tests: 'Tests',
  docs: 'Docs',
  config: 'Config',
  assets: 'Assets',
  generated: 'Generated',
};

/** Names the kind of a file as the filter does. */
export const nameKind = <F extends { readonly group: keyof typeof groupNames }>(
  file: F,
): Omit<F, 'group'> & { readonly group: string } => ({ ...file, group: groupNames[file.group] });

/** How to show the name of a file with characters that nobody can see. */
const nameShown = (path: string) => {
  const shownPath = showHidden(path);

  return shownPath === path ? {} : { shownPath };
};

/** What the header of a file says beside its name, and what it is called with that. */
const wordsFor = (file: typeof ReviewFile.Type, reason: string | undefined) => {
  const from = file.from === undefined ? [] : ['from ' + showHidden(file.from)];
  const hidden = file.hiddenCharacters === true ? ['Has hidden characters'] : [];
  const mode = file.mode === undefined ? [] : [file.mode];
  const why = reason === undefined ? [] : ['Starts closed: ' + reason];
  // Its lines say so otherwise.
  const isGone = file.status === 'D' && file.additions + file.deletions === 0;
  const gone = isGone ? ['Deleted'] : [];
  const change = [statusNames[file.status] ?? file.status, ...from].join(' ');

  // The warning comes first, because a narrow header cuts off the end.
  const note = [...hidden, ...gone, ...from, ...mode, ...why].join(' · ');
  const label = [change, ...hidden, ...mode, ...why].join(' · ');

  return { label, ...(note === '' ? {} : { note }) };
};

/** A file that the review leaves alone, which nobody can view or move. */
export const formatUnchanged = (file: typeof ReviewFile.Type): Diff => ({
  ...file,
  ...nameShown(file.path),
  group: groupNames[file.group],
  kind: 'change',
  label: 'Not changed',
  note: 'Not changed',
  unchanged: true,
});

export const formatFiles = (
  review: typeof Review.Type,
  { viewed, changed }: typeof Marks.Type,
): Diff[] => {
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

    // A file that changed since it was viewed opens, so that the reviewer sees it.
    const reason = opened.has(index) ? undefined : file.reason;

    return {
      ...file,
      ...nameShown(file.path),
      group: groupNames[file.group],
      kind,
      ...wordsFor(file, reason),
      ...(reason === undefined && !closed.has(index) ? {} : { closed: true }),
    };
  });
};

export const noFilter = { kinds: [], only: '' };

const noSelection = { selection: [], anchor: [] };

export const countKinds = (files: readonly { group: string }[]): Ready['groups'] => {
  const counts = new Map<string, number>();

  for (const { group } of files) {
    counts.set(group, (counts.get(group) ?? 0) + 1);
  }

  return Array.from(counts, ([name, count]) => ({ name, count }));
};

// The host lists files by kind, so only the other grouping needs an order of its own.
export const orderBy = (
  files: readonly { path: string }[],
  grouping: (typeof Choices.Type)['grouping'],
): number[] => (grouping === 'folder' ? folderOrder(files) : Array.from(files.keys()));

export const closedAtFirst = (files: readonly { closed?: boolean }[]): readonly number[] =>
  files.flatMap((file, index) => (file.closed === true ? [index] : []));

/** A document says what it hides once it is drawn, and a file that hides only its end once it is read. */
export const shownAtFirst = (
  { gaps: all, quiet, markdown, image, picture }: Diff,
  { rendered, hideWhitespace }: typeof Choices.Type,
): typeof Shown.Type => {
  const gaps = hideWhitespace && quiet ? quiet.gaps : all;
  const hasSource = markdown === true || image === true;
  const isDocument = hasSource ? rendered : picture === true;

  return !isDocument && hidesCode(gaps) ? 'part' : null;
};

/** How a file with a preview is drawn, until the diff says something else. */
export const viewAtFirst = (
  { markdown, image }: Pick<Diff, 'image' | 'markdown'>,
  { rendered }: Pick<typeof Choices.Type, 'rendered'>,
): typeof FileView.Type => {
  if (markdown !== true && image !== true) {
    return null;
  }

  return rendered ? 'rendered' : 'source';
};

/** Says that the branch that the reader wants as the default one is not there. */
export const describeMissing = ({
  base,
  defaultBase = base,
  namedDefault,
}: Pick<typeof Review.Type, 'base' | 'defaultBase' | 'namedDefault'>): string | undefined =>
  namedDefault?.isFound === false
    ? 'No branch is named ' + namedDefault.name + ', so ' + defaultBase + ' counts as the default.'
    : undefined;

const describeParent = ({
  base,
  defaultBase = base,
  leftBase,
}: typeof Review.Type): string | undefined => {
  if (!leftBase) {
    return undefined;
  }

  const { name, isMerged } = leftBase;

  return isMerged
    ? name + ' is in ' + defaultBase + ' now, so this compares with ' + base + '.'
    : 'All that this branch shares with ' +
        name +
        ' is in ' +
        defaultBase +
        ' too, so this compares with ' +
        base +
        '.';
};

/** Says why the review does not compare with what the reader chose. */
export const describeLeft = (review: typeof Review.Type): string | undefined => {
  const reasons = [describeMissing(review), describeParent(review)].filter(
    (reason) => reason !== undefined,
  );

  return reasons.length === 0 ? undefined : reasons.join(' ');
};

export const openReview = ({
  review,
  marks,
  comments,
  place,
  choices,
  repositories,
  problem,
  settingsProblem,
}: Omit<ReturnType<typeof ReviewMessage.LoadedReview>, '_tag'>): Ready => {
  // The diff says which one it draws once it has measured its width.
  const drawn: typeof DrawnLayout.Type = choices.layout === 'unified' ? 'unified' : 'split';
  const files = formatFiles(review, marks);
  const sorted = orderBy(files, choices.grouping);

  const opened = narrow({
    state: 'ready' as const,
    review: { ...review, files },
    version: 0,
    load: { step: 'none' as const, version: 0, view: 'newest' as const },
    loadProblem: undefined,
    since: undefined,
    seenSince: undefined,
    sinceProblem: undefined,
    whole: undefined,
    startsAt: undefined,
    place,
    holdsCurrent: false,
    switcher: closedSwitcher,
    visited: [],
    newer: undefined,
    pushed: undefined,
    visible: true,
    gone: undefined,
    groups: countKinds(files),
    ...noFilter,
    pinned: undefined,
    ...noSelection,
    query: '',
    text: '',
    found: undefined,
    at: 0,
    atMatch: false,
    waits: undefined,
    openMatches: [],
    searchProblem: undefined,
    names: [],
    foundUnchanged: [],
    related: { path: '', paths: [] },
    used: 0,
    bases: undefined,
    basesProblem: undefined,
    openedBases: false,
    askedBases: 0,
    baseNotice: describeLeft(review),
    unchanged: [],
    choices,
    unsaved: {},
    saving: [],
    exposed: [],
    problem: undefined,
    choicesProblem: problem,
    settingsProblem,
    fileProblem: review.lagottoFile?.problem,
    passed: [],
    repositories,
    settings: { open: false, page: undefined, scope: undefined },
    removed: undefined,
    keyboard: false,
    t3: unaskedT3,
    work: [],
    newProjects: [],
    lacksFont: false,
    fonts: [],
    viewed: marks.viewed,
    parts: marks.parts,
    replaced: [],
    changed: marks.changed,
    queue: marks.queue,
    cleared: marks.cleared,
    undoable: [],
    reading: undefined,
    past: [],
    future: [],
    pointed: undefined,
    updated: [],
    unsavedMarks: [],
    unsavedPlaces: [],
    unsavedWaited: [],
    saves: 0,
    marksProblem: marks.problem,
    comments: comments.shown,
    confirmedComments: confirmedTexts(comments.shown),
    commentNotice: undefined,
    unsavedComments: [],
    savingComments: false,
    commentsProblem: comments.problem,
    deletedComments: [],
    justDeleted: 0,
    sorted,
    selected: 0,
    leftFor: [],
    recent: [],
    act: 'visit' as const,
    target: 0,
    wentTo: undefined,
    line: undefined,
    sequence: 0,
    beside: closedBeside,
    besideMenu: false,
    reached: '',
    closed: closedAtFirst(files),
    shown: files.map((file) => shownAtFirst(file, choices)),
    views: files.map((file) => viewAtFirst(file, choices)),
    shownBeside: undefined,
    opened: [],
    folders: { open: false, closed: false },
    foldFolders: { closed: false, sequence: 0 },
    copyFailed: false,
    copying: undefined,
    told: undefined,
    placed: undefined,
    paused: undefined,
    editorProblem: undefined,
    copyable: false,
    drawn,
  });

  const wentTo =
    (place && fileAt(place, review.files, opened.listed, choices.grouping)) ?? opened.listed[0];

  const first = wentTo ?? sorted[0] ?? 0;

  return { ...withLeft(opened), selected: first, target: first, wentTo };
};

/** Opens the folder that came while the review loaded. */
const openNext = (model: { readonly state: string; readonly opensNext?: string }) =>
  model.opensNext === undefined ? [] : [FindProject.make({ dropped: model.opensNext })];

/** Opens the review once the host has read it. */
export const openingUpdates = {
  LoadedReview: ReviewDefinition.update('LoadedReview', (context, { _tag, ...loaded }) =>
    context.set(openReview(loaded)).run(...openNext(context.model)),
  ),
  FoundNothing: ReviewDefinition.update('FoundNothing', (context, { reviews, now, problem }) =>
    context
      .set({ state: 'empty', reviews, now, problem, removed: undefined })
      .run(EnterStart.make({}), ...openNext(context.model)),
  ),
  PickedOpened: ReviewDefinition.update('PickedOpened', (context, { folder }) =>
    context.model.state === 'empty'
      ? context.set({ state: 'loading' }).run(ReadReview.make({ folder }))
      : context.model,
  ),
};
