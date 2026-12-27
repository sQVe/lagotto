import type { Mark, Placed, Queued } from '../core/review.ts';
import type { Action } from '../kit/FileTree/model.ts';
import { icons } from '../kit/icons/icons.ts';
import { plural } from '../kit/plural.ts';
import {
  doneIn,
  isWaiting,
  nextInFiles,
  turnViewed,
  withoutCleared,
  withUnsaved,
} from './viewed.ts';

interface Many {
  readonly isEvery: boolean;
  readonly review: string;
  readonly putOff: string;
  readonly canPutOff: boolean;
}

type Viewing = Parameters<typeof turnViewed>[0];

type Place = 'review' | 'files' | 'done';

type Turned<M> = Omit<ReturnType<typeof turnViewed<M & Viewing>>, 'next' | 'below'> & {
  /** The file to go on to, or nothing to stay. */
  readonly next: number | undefined;
};

const without = <M extends Viewing>(model: M, index: number): M => ({
  ...model,
  queue: model.queue.filter((queued) => queued.index !== index),
});

const withLast = <M extends Viewing>(model: M, queued: typeof Queued.Type): M => ({
  ...withoutCleared(model, queued.index),
  queue: [...without(model, queued.index).queue, queued],
});

/** Puts a file last in the queue, or back in Files when it is there. One that is done is to view again. */
export const turnReview = <M extends Viewing>(
  model: M,
  index: number,
  within: readonly number[] = model.listed,
): Turned<M> => {
  if (model.viewed.includes(index)) {
    const { model: unviewed, marks } = turnViewed(model, index);

    return { model: withLast(unviewed, { index, off: false }), marks, next: undefined };
  }

  if (isWaiting(model, index)) {
    return { ...withUnsaved(without(model, index), []), next: undefined };
  }

  const reachable = { ...model, listed: within };
  const next = doneIn(model).has(index) ? undefined : nextInFiles(reachable, index);

  return { ...withUnsaved(withLast(model, { index, off: false }), []), next };
};

/** Puts a file off until the others in the queue are done, or nothing when it is the last one. */
export const putOff = <M extends Viewing>(
  model: M,
  waiting: readonly number[],
  index: number,
  within: readonly number[] = model.listed,
): Turned<M> | undefined => {
  if (!waiting.includes(index) || waiting.at(-1) === index) {
    return undefined;
  }

  const isWithin = new Set(within);
  const next = waiting.slice(waiting.indexOf(index) + 1).find((other) => isWithin.has(other));

  return { ...withUnsaved(withLast(model, { index, off: true }), []), next };
};

export const clearNames = {
  clear: 'Clear the rest',
  undo: 'Undo Clear the rest',
  putBack: 'Put back files not read',
};

/** What the button that clears files says, while there are any. */
const describeClear = (count: number): { name: string; detail: string } | undefined =>
  count > 0
    ? { name: clearNames.clear, detail: plural(count, 'file') + ', marked as not read' }
    : undefined;

export const moveNames = {
  review: (isInQueue: boolean): string => (isInQueue ? 'Move back to Files' : 'Add to queue'),
  putOff: 'Move to end of queue',
};

export const returnName = 'Put back in Files';

/** What moves several files at once, and whether all of them are in the queue already. */
export const describeMany = (files: readonly number[], waiting: readonly number[]): Many => {
  const queued = new Set(waiting);
  const inQueue = files.filter((index) => queued.has(index)).length;
  const count = plural(files.length, 'file');
  const isEvery = inQueue === files.length;

  return {
    isEvery,
    review: isEvery ? 'Move ' + count + ' back to Files' : 'Add ' + count + ' to queue',
    putOff: 'Move ' + plural(inQueue, 'file') + ' to end of queue',
    canPutOff: inQueue > 0 && inQueue < waiting.length,
  };
};

/** What the buttons in the sidebar do: those on the headings with many files, and the others with one. */
export const listActions = (
  clearing: number,
  returning: number,
  keys: readonly string[],
): readonly Action[] => {
  const clear = describeClear(clearing);
  const detail = plural(returning, 'file') + ', back to Files';
  const putBack = { icon: 'putBack' as const, name: clearNames.putBack, detail };

  return [
    {
      section: 'Queue',
      row: { icon: icons.unreview, name: moveNames.review(true), keys },
      drop: { label: 'Queue', icon: icons.review, sorted: true },
    },
    {
      section: 'Files',
      ...(clear ? { heading: { icon: 'toDone' as const, ...clear } } : {}),
      row: { icon: icons.review, name: moveNames.review(false), keys },
      drop: { label: 'Files', icon: icons.undo, sorted: false },
    },
    {
      section: 'Done',
      ...(returning > 0 ? { heading: putBack } : {}),
      row: { icon: icons.undo, name: returnName },
      drop: { label: 'Not read', icon: icons.unread, sorted: false },
    },
  ];
};

/** Puts files in Done without a mark, because nobody read them. */
export const clearFiles = <M extends Viewing>(
  model: M,
  indices: readonly number[],
): { model: M; marks: Turned<M>['marks'] } => {
  const added = new Set(indices);
  const others = model.cleared.filter(({ index }) => !added.has(index));
  const cleared = [...others, ...indices.map((index) => ({ index, changed: false }))];

  return withUnsaved({ ...model, cleared }, []);
};

/** Puts files that were cleared back in Files. */
export const undoClear = <M extends Viewing>(
  model: M,
  indices: readonly number[],
): { model: M; marks: Turned<M>['marks'] } => {
  const removed = new Set(indices);
  const cleared = model.cleared.filter(({ index }) => !removed.has(index));

  return withUnsaved({ ...model, cleared }, []);
};

/** Where the files of a section in the sidebar are. */
export const placeOf = (section: string): Place => {
  if (section === 'Queue') {
    return 'review';
  }

  return section === 'Done' ? 'done' : 'files';
};

/** The files in Done that nobody read. */
export const returnable = ({ viewed, cleared }: Pick<Viewing, 'viewed' | 'cleared'>): number[] => {
  const seen = new Set(viewed);

  return cleared
    .filter(({ index, changed }) => !changed && !seen.has(index))
    .map(({ index }) => index);
};

/** The files that a move changes. One viewed in part is not done, and nobody clears it by hand. */
const movable = (model: Viewing, indices: readonly number[], to: Place) => {
  const done = doneIn(model);
  const begun = new Set(model.parts.map(({ index }) => index));

  const moves = {
    review: () => true,
    files: (index: number) => done.has(index) || isWaiting(model, index),
    done: (index: number) => !done.has(index) && !begun.has(index),
  };

  return indices.filter(moves[to]);
};

/** Puts files in a list, in the order given. In the queue they go before a file, or else last. */
export const moveFiles = <M extends Viewing>(
  model: M,
  indices: readonly number[],
  { to, before }: { readonly to: Place; readonly before?: number | undefined },
): Pick<Turned<M>, 'model' | 'marks'> & { readonly moved: readonly number[] } => {
  const moved = movable(model, indices, to);
  const isMoved = new Set(moved);
  const marks: (typeof Mark.Type)[] = [];
  let turned = model;

  for (const index of moved) {
    if (turned.viewed.includes(index)) {
      const unviewed = turnViewed(turned, index);

      turned = unviewed.model;
      marks.push(...unviewed.marks);
    }

    turned = withoutCleared(turned, index);
  }

  const left = turned.queue.filter(({ index }) => !isMoved.has(index));
  // Several files stay where they are during a drag, so they can be dropped before one of their own.
  const from = turned.queue.findIndex(({ index }) => index === before);
  const after = from === -1 ? [] : turned.queue.slice(from);
  const goal = after.find(({ index }) => !isMoved.has(index));
  const found = left.findIndex(({ index }) => index === goal?.index);
  const place = found === -1 ? left.length : found;
  const added = to === 'review' ? moved.map((index) => ({ index, off: false })) : [];
  const queue = left.toSpliced(place, 0, ...added);
  const placed = { ...turned, queue };

  if (to !== 'done') {
    return { ...withUnsaved(placed, marks), moved };
  }

  const cleared = [...turned.cleared, ...moved.map((index) => ({ index, changed: false }))];

  return { ...withUnsaved({ ...placed, cleared }, marks), moved };
};

/** Says where files are now, including the neighbours that locate them in the queue. */
export const placesOf = (
  { queue, cleared }: Pick<Viewing, 'queue' | 'cleared'>,
  moved: readonly number[],
  {
    otherwise = 'files',
    waited = [],
  }: { readonly otherwise?: 'files' | 'uncleared'; readonly waited?: readonly number[] } = {},
): (typeof Placed.Type)[] => {
  const unread = doneIn({ viewed: [], cleared });
  const indices = new Set(moved);
  const first = queue.findIndex(({ index }) => indices.has(index));
  // The next neighbour can be gone by the time the move is saved.
  const waiting = first === -1 ? [] : queue.slice(first);
  const known = new Set(waiting.map(({ index }) => index));
  const others = Array.from(indices).filter((index) => !known.has(index));

  const placeOther = (index: number): typeof Placed.Type => {
    if (!unread.has(index)) {
      return { index, place: waited.includes(index) ? 'files' : otherwise };
    }

    return { index, place: 'cleared', ...(waited.includes(index) ? { waited: true } : {}) };
  };

  const placeQueued = ({ index, off }: typeof Queued.Type): typeof Placed.Type => {
    const file = { index, place: 'review' as const, off };

    return indices.has(index) ? file : { ...file, following: true };
  };

  return [...others.map(placeOther), ...waiting.map(placeQueued)];
};
