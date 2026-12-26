import { Equal, Struct } from 'effect';

import { noFile } from '../../../core/review.ts';
import type { ShownComment } from '../../../core/review.ts';
import { moveBeside } from '../../beside/beside.ts';
import { leaveFinished } from '../../narrowing.ts';
import { sameFiles } from '../../reload/sameFiles.ts';
import type { SameFiles } from '../../reload/sameFiles.ts';
import type { Ready } from '../definition.ts';
import { isOtherReview, moveMatches, showNewer } from './newer.ts';

type Newer = Parameters<typeof showNewer>[1];

/** Whether only the changes since an earlier load are on screen. */
export const isSince = ({ review }: Pick<Ready, 'review'>): boolean => review.since !== undefined;

/** Whether there is anything to show since an earlier load. */
export const hasSince = ({ since }: Pick<Ready, 'since'>): boolean => (since?.edits ?? 0) > 0;

/** Where a version starts that does not go on from where the reader was. */
export const startIn = ({ startsAt }: Pick<Ready, 'startsAt'>): { startsAt?: number } =>
  startsAt === undefined ? {} : { startsAt };

/** What the reader goes back to in the whole review. */
const leaveWhole = (model: Ready, { now }: SameFiles, next: Ready): Ready['whole'] => ({
  files: model.review.files,
  arrived: Struct.pick(next, ['selected', 'selection', 'pinned']),
  ...(now(model.selected) === undefined ? { left: model.selected } : {}),
  ...Struct.pick(model, [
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
const pickInWhole = (
  { selection, anchor, pinned }: Ready,
  whole: NonNullable<Ready['whole']>,
  { now, allNow, isKnown }: SameFiles,
): Partial<Pick<Ready, 'selection' | 'anchor' | 'pinned'>> => {
  const { arrived } = whole;

  // They could not take away a file that was not there, but a new selection takes its place.
  const isAdjusted = selection.some((index) => arrived.selection.includes(index));
  const others = isAdjusted ? whole.selection.filter((index) => !isKnown(index)) : [];
  const selected = [...others, ...allNow(selection)].toSorted((one, other) => one - other);

  return {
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

/** Goes on from the whole review as the reader left it, with what they did since. */
const returnToWhole = (model: Ready): Ready => {
  if (!model.whole) {
    return model;
  }

  const { files, updated, ...left } = Struct.omit(model.whole, ['arrived', 'left']);
  const same = sameFiles(model.review.files, files);
  const before = sameFiles(files, model.review.files);
  const stillUpdated = new Set(model.updated);

  const move = (comment: typeof ShownComment.Type) =>
    comment.kind === 'review' ? comment : { ...comment, index: same.now(comment.index) ?? noFile };

  return {
    ...model,
    ...left,
    ...pickInWhole(model, model.whole, same),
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

/** Shows the review that was read for a load, or for another view of what is loaded. */
export const showRead = (given: Ready, newer: Newer): Ready => {
  // The files can get other numbers, and the way back must not bring a finished one along.
  const model = leaveFinished(given);
  const { view } = model.load;
  const { since } = model;

  if (view === 'newest') {
    const before = returnToWhole(model);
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

  const left = returnToWhole(model);
  const from = view === 'since' ? { ...left, replaced: [] } : left;
  const next = showNewer(from, newer);
  const same = sameFiles(model.review.files, newer.review.files);

  const shown = {
    ...next,
    load: { ...next.load, ...Struct.pick(model.load, ['left']) },
    gone: undefined,
    newer: moveNews(model, same),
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

  return {
    ...shown,
    whole: leaveWhole(model, same, shown),
    since: { ...since, isNew: false },
    seenSince: since.opened,
    // Every file is another one here than in the whole review, which says nothing about the load.
    updated: same.allNow(model.updated),
    reached: 'Changes since ' + since.when,
  };
};
