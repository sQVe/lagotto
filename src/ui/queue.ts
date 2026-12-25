import type { Placed, Queued } from '../core/review.ts';
import { isWaiting, nextInFiles, turnViewed, withUnsaved } from './viewed.ts';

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
  ...model,
  queue: [...without(model, queued.index).queue, queued],
});

/** Puts a file last in Review, or back in Files when it is there. A viewed one is to view again. */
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

  const next = nextInFiles({ ...model, listed: within }, index);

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

/** Says where files are now. Those in Review keep their order, because each one goes last. */
export const placesOf = (
  { queue }: Pick<Viewing, 'queue'>,
  moved: readonly number[],
): (typeof Placed.Type)[] => {
  const indices = new Set(moved);
  const first = queue.findIndex(({ index }) => indices.has(index));
  // The host puts what it gets last, so what comes after a file has to follow it.
  const waiting = first === -1 ? [] : queue.slice(first);
  const known = new Set(waiting.map(({ index }) => index));
  const others = Array.from(indices).filter((index) => !known.has(index));

  return [
    ...others.map((index) => ({ index, place: 'files' as const })),
    ...waiting.map(({ index, off }) => ({ index, place: 'review' as const, off })),
  ];
};
