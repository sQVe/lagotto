import { Struct } from 'effect';

import { commentedFile } from '../../../core/review.ts';
import type { Marks, Review } from '../../../core/review.ts';
import { moveBeside } from '../../beside/beside.ts';
import { loadComments } from '../../comments.ts';
import { narrow, outdate } from '../../narrowing.ts';
import { nearestNow, sameFiles, stillListed } from '../../reload/sameFiles.ts';
import type { SameFiles } from '../../reload/sameFiles.ts';
import { countMatches, matchAt } from '../../textSearch/textSearch.ts';
import { doneIn, withLeft } from '../../viewed.ts';
import type { Ready, ReviewMessage } from '../definition.ts';
import { settle } from '../moving.ts';
import {
  closedAtFirst,
  countKinds,
  describeLeft,
  formatFiles,
  openReview,
  orderBy,
  shownAtFirst,
  viewAtFirst,
} from '../opening.ts';

const describeGone = (path: string, hasComments: boolean) =>
  path +
  ' is no longer in the diff.' +
  (hasComments ? ' Its comments are still in the list of comments.' : '');

const describeLoaded = (model: Ready, { base }: typeof Review.Type) =>
  base === model.review.base ? 'Loaded changes' : 'Compared with ' + base;

/** Remembers which branch an answer left that a mark came before. A pick is about something else. */
export const keepLeft = (model: Ready, { id, branch, leftBase }: typeof Review.Type): Ready => {
  const isPicked = model.load.base !== undefined;
  // Another view of what is loaded says it again.
  const isKnown = id === model.review.id;
  const isAboutThis = branch === model.review.branch && !isKnown;

  return leftBase === undefined || isPicked || !isAboutThis
    ? model
    : { ...model, load: { ...model.load, left: leftBase } };
};

const describeBase = ({ load: { left } }: Ready, review: typeof Review.Type) =>
  describeLeft({ ...(left ? { leftBase: left } : {}), ...review });

/** The branches as they were listed, unless the first ones are others now. */
const keepBases = ({ bases, review: before }: Ready, now: typeof Review.Type) => {
  const chosen = [now, before].find(({ defaultBase }) => defaultBase !== undefined);
  const isSame = chosen === undefined || chosen.base === bases?.parent?.name;

  return isSame && now.leftBase === undefined ? bases : undefined;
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
export const moveMatches = (
  { found, at }: Pick<Ready, 'found' | 'at'>,
  { now }: SameFiles,
): Pick<Ready, 'found' | 'at'> => {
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

/** The unchanged file beside the diff, which stays there until the newer version has read it too. */
const unchangedOnScreen = ({ beside: { open, place }, unchanged }: Ready) =>
  unchanged.filter(({ path }) => open && place.kind === 'unchanged' && place.path === path);

/** The file to be in after a load: the same one, or else the closest one that is listed. */
const currentNow = (model: Ready, newer: Pick<Ready, 'listed' | 'sorted'>, same: SameFiles) => {
  const now = stillListed(same, newer.listed);
  const around = model.listed.includes(model.selected) ? model.listed : model.order;
  // The files that the reader saw alone can all be gone. A done one is last in the tree, so go on
  // from where it was.
  const everything = doneIn(model).has(model.selected) ? model.sorted : model.order;

  const near =
    nearestNow({ now }, around, model.selected) ??
    nearestNow({ now }, everything, model.selected) ??
    newer.listed[0];

  return near ?? same.now(model.selected) ?? newer.sorted[0] ?? 0;
};

/** What was viewed before all of a file was, while the file is viewed and its lines are the same. */
const stillReplaced = (
  model: Ready,
  files: ReturnType<typeof formatFiles>,
  { viewed }: typeof Marks.Type,
  { now }: SameFiles,
) =>
  model.replaced.flatMap((part) => {
    const index = now(part.index);

    if (index === undefined || !viewed.includes(index)) {
      return [];
    }

    const version = files[index]?.version;
    const isSame = version !== undefined && version === model.review.files[part.index]?.version;

    return isSame ? [{ ...part, index }] : [];
  });

/** The files that are new or have another diff, and those the reader has not been to since a load. */
const findUpdated = (
  model: Ready,
  { base }: typeof Review.Type,
  files: ReturnType<typeof formatFiles>,
  { viewed, changed, cleared }: typeof Marks.Type,
  same: SameFiles,
) => {
  const versions = new Map(
    model.review.files.map(({ version }, index) => [same.now(index), version]),
  );

  const left = new Set(same.allNow(model.updated));
  // Against another branch, files come and go without any edit.
  const isSameBase = base === model.review.base;
  // One that changed since the reader was done with it says that instead.
  const known = new Set([...viewed, ...changed, ...cleared.map(({ index }) => index)]);

  return files.flatMap(({ version }, index) => {
    const before = versions.get(index);
    const isChanged = before !== undefined && version !== undefined && before !== version;
    const isNewer = !same.isKnown(index) || isChanged;

    const isEdited = isSameBase && isNewer;
    const isUpdated = isEdited || left.has(index);

    return isUpdated && !known.has(index) ? [index] : [];
  });
};

/** Shows a newer version of the review and keeps what the reader set, opened and closed. */
export const showNewer = (
  model: Ready,
  { version, review, marks, comments }: Omit<ReturnType<typeof ReviewMessage.LoadedAgain>, '_tag'>,
): Ready => {
  const { choices, repositories } = model;

  const current = {
    version,
    load: { step: 'none' as const, version, view: 'newest' as const },
    loadProblem: undefined,
    newer: undefined,
  };

  // Another branch is another review. Only what belongs to the window stays.
  if (review.branch !== model.review.branch) {
    const kept = Struct.pick(model, [
      'unsaved',
      'problem',
      'choicesProblem',
      'settingsProblem',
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
  const hasComments = model.comments.some((comment) => commentedFile(comment) === model.selected);
  const gone = isGone ? describeGone(path, hasComments) : undefined;
  const pinned = model.pinned === undefined ? undefined : same.now(model.pinned);
  const baseNotice = describeBase(model, review);
  const reached = baseNotice ?? gone ?? describeLoaded(model, review);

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
    updated: findUpdated(model, review, files, marks, same),
    replaced: stillReplaced(model, files, marks, same),
    undoable: [],
    queueBefore: [],
    unsavedMarks: [],
    unsavedPlaces: [],
    unsavedWaited: [],
    marksProblem: marks.problem,
    fileProblem: shownProblem,
    closed: closedAtFirst(files),
    shown: files.map((file) => shownAtFirst(file, choices)),
    views: files.map((file) => viewAtFirst(file, choices)),
    shownBeside: undefined,
    opened: [],
    copyable: false,
    similar: undefined,
    names: [],
    foundUnchanged: [],
    unchanged: unchangedOnScreen(model),
    gone,
    baseNotice,
    bases: keepBases(model, review),
    reached,
    beside: moveBeside(
      model.beside,
      same.now,
      files.map(({ path: listed }) => listed),
    ),
  });

  const settled = settle(withLeft({ ...newer, selected: currentNow(model, newer, same) }));

  // The diff finds the place of the reader itself, so it has nothing to do. It needs the target only
  // when no file that was on screen is left.
  return { ...settled, act: 'visit', target: settled.selected, sequence: model.sequence };
};
