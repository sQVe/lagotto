import { Schema } from 'effect';

import type { ChangedLines } from '../changedLines.ts';

/** A file that Git no longer tracks can be back as a new one, so the path alone is not enough. */
export interface MarkedFile {
  readonly path: string;
  readonly deleted: boolean;
}

export type PlacedFile = MarkedFile & {
  readonly place: 'review' | 'files';
  readonly off?: boolean | undefined;
  /** What the reader saw it change, unless that cannot be read. */
  readonly changes?: ChangedLines | undefined;
};

/** A file that the reader wants to review. */
export const QueuedFile = Schema.Struct({
  path: Schema.String,
  deleted: Schema.Boolean,
  /** Whether the reader put it off. */
  off: Schema.optionalKey(Schema.Boolean),
});

type Queue = readonly (typeof QueuedFile.Type)[];

export const keyOf = ({ path, deleted }: MarkedFile): string => JSON.stringify([path, deleted]);

/** Takes files out of the queue, and puts others first in it unless they wait there already. */
export const requeue = (
  queue: Queue,
  { done, first }: { readonly done: ReadonlySet<string>; readonly first: readonly MarkedFile[] },
): Queue => {
  const known = new Set(queue.map(keyOf));
  const isNew = (id: string) => !known.has(id) && !done.has(id);
  const added = first.filter((file) => isNew(keyOf(file)));
  const left = queue.filter((file) => !done.has(keyOf(file)));

  return [...added, ...left];
};

/**
 * Moves files to the end of the queue, in their order, or out of it. The others stay as they are,
 * because another window can have moved them.
 */
export const placeFiles = (queue: Queue, places: readonly PlacedFile[]): Queue => {
  const moved = new Set(places.map(keyOf));
  const left = queue.filter((file) => !moved.has(keyOf(file)));

  const added = places.flatMap(({ path, deleted, place, off }) => {
    const file = off === true ? { path, deleted, off } : { path, deleted };

    return place === 'review' ? [file] : [];
  });

  return [...left, ...added];
};
