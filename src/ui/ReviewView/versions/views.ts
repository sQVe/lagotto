import { Equal, Struct } from 'effect';

import { noFile } from '../../../core/review.ts';
import type { ShownComment } from '../../../core/review.ts';
import { moveBeside } from '../../beside/beside.ts';
import { leaveFinished } from '../../narrowing.ts';
import { keyOf, sameFiles } from '../../reload/sameFiles.ts';
import type { SameFiles } from '../../reload/sameFiles.ts';
import type { Ready } from '../definition.ts';
import { nameKind } from '../opening.ts';
import { historyAfter, moveQueue, withWholeQueue } from './historyAfter.ts';
import { isOtherReview, moveMatches, showNewer } from './newer.ts';

type Newer = Parameters<typeof showNewer>[1];

type Files = Ready['review']['files'];

/** Whether only the changes since an earlier load are on screen. */
export const isSince = ({ review }: Pick<Ready, 'review'>): boolean => review.since !== undefined;

/** Whether a load brought those. It can start them at a later version, without most of the code. */
export const isLoadedSince = (model: Pick<Ready, 'review' | 'holdsCurrent'>): boolean =>
  isSince(model) && !model.holdsCurrent;

/** Whether there is anything to show since an earlier load. */
export const hasSince = ({ since }: Pick<Ready, 'since'>): boolean => (since?.edits ?? 0) > 0;

/** Says what the edits are compared with. Only the time of a load is saved, not that of a copy. */
export const nameSince = ({ isCopied, when }: NonNullable<Ready['since']>): string =>
  isCopied ? 'Since you copied comments' : 'Since your load at ' + when;

/** Where a version starts that does not go on from where the reader was. */
export const startIn = ({ startsAt }: Pick<Ready, 'startsAt'>): { startsAt?: number } =>
  startsAt === undefined ? {} : { startsAt };

/** What the reader goes back to in the whole review. */
const leaveWhole = (
  model: Ready,
  { now }: SameFiles,
  next: Ready,
): NonNullable<Ready['whole']> => ({
  files: model.review.files,
  arrived: Struct.pick(next, ['selected', 'selection', 'pinned']),
  ...(now(model.selected) === undefined ? { left: model.selected } : {}),
  ...Struct.pick(model, [
    'queue',
    'past',
    'future',
    'selection',
    'anchor',
    'pinned',
    'closed',
    'viewed',
    'changed',
    'updated',
    'exposed',
    'order',
    'sorted',
    'listed',
  ]),
});

/** Lets a selection made among the edits also replace the files that only the whole review has. */
export const replaceSelected = ({ whole }: Pick<Ready, 'whole'>): Ready['whole'] =>
  whole && { ...whole, selection: [], arrived: { ...whole.arrived, selection: [] } };

/** What the reader sees alone in the whole review, with what they changed of that among the edits. */
export const pickInWhole = (
  { review, selection, anchor, pinned, exposed }: Ready,
  whole: NonNullable<Ready['whole']>,
): Pick<Ready, 'exposed'> & Partial<Pick<Ready, 'selection' | 'anchor' | 'pinned'>> => {
  const { arrived } = whole;
  const { now, allNow, isKnown } = sameFiles(review.files, whole.files);

  // They could not take away a file that was not there, but a new selection takes its place.
  const isAdjusted = selection.some((index) => arrived.selection.includes(index));
  const others = isAdjusted ? whole.selection.filter((index) => !isKnown(index)) : [];
  const selected = [...others, ...allNow(selection)].toSorted((one, other) => one - other);

  return {
    exposed: [...whole.exposed.filter((index) => !isKnown(index)), ...allNow(exposed)],
    ...(Equal.equals(selection, arrived.selection)
      ? {}
      : { selection: selected, anchor: allNow(anchor) }),
    ...(pinned === arrived.pinned
      ? {}
      : { pinned: pinned === undefined ? undefined : now(pinned) }),
  };
};

/** The file without edits that the reader came from, unless they went elsewhere among the edits. */
const fileLeft = ({ whole, selected }: Ready) =>
  whole?.arrived.selected === selected ? whole.left : undefined;

const byKey = <F extends Files[number] | NonNullable<Ready['since']>['files'][number]>(
  files: readonly F[],
) => new Map(files.map((file) => [keyOf(file), file]));

/** Git finds a rename in one view and not in the other, such as while a file is untracked. */
const hasSameChange = (one: Files[number], other: Files[number]) => {
  const [status, otherStatus] = [one, other].map((file) =>
    file.status === '?' ? 'A' : file.status,
  );

  return status === otherStatus && one.from === other.from;
};

/** Adds to each file with edits how it compares with the same file in the whole review. */
const compareWhole = (
  files: Files,
  whole: Files,
  edited: NonNullable<Ready['since']>['files'],
): Files => {
  const inWhole = byKey(whole);
  const amongEdited = byKey(edited);

  return files.map((file) => {
    const key = keyOf(file);
    const other = inWhole.get(key);
    const edits = amongEdited.get(key);

    if (!other) {
      return { ...file, inWhole: 'none' };
    }

    if (edits?.isAll === true && hasSameChange(file, other)) {
      return { ...file, inWhole: 'same' };
    }

    const { additions, deletions, quiet } = other;
    const own = quiet ? { quiet: Struct.pick(quiet, ['additions', 'deletions']) } : {};

    return { ...file, inWhole: { additions, deletions, ...own, isEdited: edits !== undefined } };
  });
};

/** Goes on from the whole review as the reader left it, with what they did since. */
const returnToWhole = (model: Ready, fromEdits?: Newer['marks']['fromEdits']): Ready => {
  if (!model.whole) {
    return model;
  }

  const { files, updated, ...left } = Struct.omit(model.whole, ['arrived', 'left']);
  const same = sameFiles(model.review.files, files);
  const before = sameFiles(files, model.review.files);
  const stillUpdated = new Set(model.updated);
  const matches = fromEdits ? { carried: fromEdits } : {};
  const mapped = historyAfter(model, same, matches, files, true);
  const recent = withWholeQueue(left.queue, mapped);
  const newSteps = model.past.length > 0 || model.future.length > 0;

  const move = (comment: typeof ShownComment.Type) =>
    comment.kind === 'review' ? comment : { ...comment, index: same.now(comment.index) ?? noFile };

  return {
    ...model,
    ...left,
    past: [...left.past, ...recent.past],
    future: newSteps ? recent.future : left.future,
    ...pickInWhole(model, model.whole),
    // What the reader went to among the edits is not news here either.
    updated: updated.filter((index) => {
      const shown = before.now(index);

      return shown === undefined || stillUpdated.has(shown);
    }),
    ...moveMatches(model, same),
    review: { ...model.review, files },
    whole: undefined,
    selected: same.now(model.selected) ?? left.listed[0] ?? 0,
    pointed: undefined,
    recent: same.allNow(model.recent),
    leftFor: same.allNow(model.leftFor),
    replaced: [],
    openMatches: same.allNow(model.openMatches),
    comments: model.comments.map(move),
    deletedComments: model.deletedComments.map(({ comments, order }) => ({
      comments: comments.map(move),
      order,
    })),
    beside: moveBeside(
      model.beside,
      same.now,
      files.map(({ path }) => path),
    ),
  };
};

/** Another view of the same load is as much out of date. */
const moveNews = ({ newer }: Pick<Ready, 'newer'>, { now }: SameFiles): Ready['newer'] => {
  if (!newer) {
    return undefined;
  }

  const files = newer.files.flatMap((file) => {
    const index = now(file.index);

    return index === undefined ? [] : [{ ...file, index }];
  });

  return { ...newer, files, added: newer.added + newer.files.length - files.length };
};

/** Whether a load brought the same code, as far as the versions of the files say. */
const isSameCode = (before: Ready['review'], now: Ready['review']) =>
  !isOtherReview(before, now) &&
  before.files.length === now.files.length &&
  before.files.every(({ path, version }, index) => {
    const file = now.files[index];

    return version !== undefined && file?.path === path && file.version === version;
  });

/** The next file with edits, when the one that the reader comes to only shows for a comment. */
const nextEdited = (
  { review, listed, selected }: Ready,
  { files }: NonNullable<Ready['since']>,
): number | undefined => {
  const { now } = sameFiles(review.files, files);
  const place = listed.indexOf(selected);
  const isEdited = (index: number) => now(index) !== undefined;

  return isEdited(selected)
    ? undefined
    : (listed.slice(place + 1).find(isEdited) ?? listed.slice(0, place).findLast(isEdited));
};

/** The kinds that the reader picked, while either view has files of them. */
const kindsInEither = ({ kinds }: Ready, ...reviews: readonly Pick<Newer['review'], 'files'>[]) => {
  const names = new Set(reviews.flatMap(({ files }) => files.map((file) => nameKind(file).group)));

  return kinds.filter((name) => names.has(name));
};

/** The file that the reader was in can have no new edits and still be in the whole review. */
const goneFrom = (model: Ready, whole: Ready, next: Ready): Pick<Ready, 'gone' | 'reached'> => {
  const isLeft = sameFiles(model.review.files, whole.review.files).now(model.selected);

  return next.gone === undefined || isLeft === undefined
    ? Struct.pick(next, ['gone', 'reached'])
    : { gone: undefined, reached: whole.baseNotice ?? 'Loaded changes' };
};

/** Goes on among the edits after a load, and keeps the way back to the whole of it. */
const stayAmongEdits = (
  model: Ready,
  newer: Newer,
  { found, ...shown }: NonNullable<Newer['edits']>,
): Ready => {
  const before = returnToWhole({ ...model, past: [], future: [] });
  const left = fileLeft(model);
  const kinds = kindsInEither(model, newer.review, shown.review);
  const load = { ...model.load, view: 'since' as const };
  const whole = showNewer({ ...before, kinds, load, selected: left ?? before.selected }, newer);
  const prior = sameFiles(before.review.files, whole.review.files);
  const queue = moveQueue(before.queue, prior);
  const next = showNewer({ ...model, kinds, load }, { ...newer, ...shown });
  const since = { ...found, files: found.files.map(nameKind), isNew: false };
  const same = sameFiles(whole.review.files, next.review.files);
  const isAway = sameFiles(model.review.files, next.review.files).now(model.selected) === undefined;
  const selected = (isAway ? nextEdited(next, since) : undefined) ?? next.selected;
  const arrived = { ...next, selected, target: selected };

  return {
    ...arrived,
    ...goneFrom(model, whole, next),
    review: {
      ...next.review,
      files: compareWhole(next.review.files, whole.review.files, since.files),
    },
    whole: {
      ...leaveWhole(whole, same, arrived),
      queue,
      // It can have edits by now, and is still where the reader came from.
      ...(left === undefined ? {} : { left: whole.selected }),
    },
    since,
    seenSince: since.opened,
    sinceProblem: undefined,
    // Only reading the whole of it says why its base is not saved.
    marksProblem: whole.marksProblem ?? next.marksProblem,
    // The start of the edits can have moved, which makes every file another one here.
    updated: same.allNow(whole.updated),
    startsAt: selected === next.selected ? undefined : selected,
    holdsCurrent: false,
  };
};

/** Shows the review that was read for a load, or for another view of what is loaded. */
export const showRead = (given: Ready, newer: Newer): Ready => {
  // The files can get other numbers, and the way back must not bring a finished one along.
  const model = leaveFinished(given);
  const { view } = model.load;
  const { since } = model;

  if (view === 'newest') {
    if (newer.edits) {
      return stayAmongEdits(model, newer, newer.edits);
    }

    const before = returnToWhole(model, newer.marks.fromEdits);
    const next = showNewer(before, newer);

    return {
      ...next,
      since: undefined,
      seenSince: isSameCode(before.review, next.review) ? model.seenSince : undefined,
      sinceProblem: undefined,
      startsAt: undefined,
      holdsCurrent: false,
    };
  }

  const left = returnToWhole(model, newer.marks.fromEdits);
  const from = view === 'since' ? { ...left, replaced: [], past: [], future: [] } : left;
  const newest = showNewer(from, newer);
  const same = sameFiles(model.review.files, newer.review.files);

  const shown = {
    ...newest,
    load: { ...newest.load, ...Struct.pick(model.load, ['left']) },
    gone: undefined,
    newer: moveNews(model, same),
    pushed: model.pushed,
    baseNotice: model.baseNotice,
    bases: model.bases,
    startsAt: undefined,
    holdsCurrent: true,
  };

  if (view === 'whole' || !since) {
    const leftFile = view === 'whole' ? fileLeft(model) : undefined;
    const isBack = leftFile !== undefined && shown.listed.includes(leftFile);

    return {
      ...shown,
      ...(isBack ? { selected: leftFile, startsAt: leftFile } : {}),
      reached: 'Whole branch',
    };
  }

  const isAway = same.now(model.selected) === undefined;
  const next = isAway ? nextEdited(shown, since) : undefined;
  const arrived = next === undefined ? shown : { ...shown, selected: next, startsAt: next };

  return {
    ...arrived,
    review: {
      ...arrived.review,
      files: compareWhole(arrived.review.files, model.review.files, since.files),
    },
    whole: leaveWhole(model, same, arrived),
    since: { ...since, isNew: false },
    seenSince: since.opened,
    // Every file is another one here than in the whole review, which says nothing about the load.
    updated: same.allNow(model.updated),
    reached: nameSince(since),
  };
};
