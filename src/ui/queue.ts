import type { Placed, Queued } from '../core/review.ts';
import { plural } from '../kit/plural.ts';
import {
  doneIn,
  isWaiting,
  nextInFiles,
  turnViewed,
  withoutCleared,
  withUnsaved,
} from './viewed.ts';

type Viewing = Parameters<typeof turnViewed>[0];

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

/** Puts a file last in Review, or back in Files when it is there. One that is done is to view again. */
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

/** Puts a file off until the others in Review are done, or nothing when it is the last one. */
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

export const clearNames = { clear: 'Clear the rest', undo: 'Undo Clear the rest' };

/** What the button that clears files says, while there are any. */
export const describeClear = (count: number): { name: string; detail: string } | undefined =>
  count > 0
    ? { name: clearNames.clear, detail: plural(count, 'file') + ', marked as not read' }
    : undefined;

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

/** Says where files are now. Those in Review keep their order, because each one goes last. */
export const placesOf = (
  { queue, cleared }: Pick<Viewing, 'queue' | 'cleared'>,
  moved: readonly number[],
  otherwise: 'files' | 'uncleared' = 'files',
): (typeof Placed.Type)[] => {
  const unread = doneIn({ viewed: [], cleared });
  const indices = new Set(moved);
  const first = queue.findIndex(({ index }) => indices.has(index));
  // The host puts what it gets last, so what comes after a file has to follow it.
  const waiting = first === -1 ? [] : queue.slice(first);
  const known = new Set(waiting.map(({ index }) => index));
  const others = Array.from(indices).filter((index) => !known.has(index));

  return [
    ...others.map((index) => ({
      index,
      place: unread.has(index) ? ('cleared' as const) : otherwise,
    })),
    ...waiting.map(({ index, off }) => ({ index, place: 'review' as const, off })),
  ];
};
