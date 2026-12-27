import { Schema } from 'effect';

import { printOf } from '../changedLines.ts';
import type { ChangedLines } from '../changedLines.ts';

/** A file that Git shows under another name than its old version has. */
export interface RenamedFile {
  readonly path: string;
  readonly from: string;
}

/** A file that Git no longer tracks can be back as a new one, so the path alone is not enough. */
export interface MarkedFile {
  readonly path: string;
  readonly deleted: boolean;
}

export type PlacedFile = MarkedFile & {
  /** Undoing a clear only takes the file off the list of cleared ones. */
  readonly place: 'review' | 'files' | 'cleared' | 'uncleared';
  readonly off?: boolean | undefined;
  readonly following?: true | undefined;
  /** Whether the reader took a cleared file out of the queue. */
  readonly waited?: boolean | undefined;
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

/** A file that the reader cleared without reading it. */
export const ClearedFile = Schema.Struct({
  path: Schema.String,
  deleted: Schema.Boolean,
  /** A fingerprint of everything it changed by then. */
  print: Schema.String,
  /** Stands for all that it held by then, unless Git did not say. */
  content: Schema.optionalKey(Schema.String),
});

type Queue = readonly (typeof QueuedFile.Type)[];
type Cleared = readonly (typeof ClearedFile.Type)[];

export const keyOf = ({ path, deleted }: MarkedFile): string => JSON.stringify([path, deleted]);

/** Whether a cleared file was edited since, and not only compared with something else. */
export const isEditedSince = (file: typeof ClearedFile.Type, now: ChangedLines): boolean => {
  const isSame = file.content !== undefined && file.content === now.content;
  // Another base can also add a rename or a mode that nobody saw.
  const isOnlyCompared = isSame && now.isPlain === true;

  return !isOnlyCompared && file.print !== printOf(now);
};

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

/** Insert each group before the next file that still waits, leaving other windows' changes alone. */
export const placeFiles = (queue: Queue, places: readonly PlacedFile[]): Queue => {
  const moved = new Set<string>();
  const before = new Map<string, Queue>();
  let group: (typeof QueuedFile.Type)[] = [];

  for (const placed of places) {
    const id = keyOf(placed);

    if (placed.following) {
      if (group.length > 0) {
        before.set(id, group);
        group = [];
      }

      continue;
    }

    moved.add(id);

    if (placed.place === 'review') {
      const { path, deleted, off } = placed;

      const file = off === true ? { path, deleted, off } : { path, deleted };

      group.push(file);
    }
  }

  const left = queue.filter((file) => !moved.has(keyOf(file)));
  const sorted = left.flatMap((file) => before.get(keyOf(file))?.concat(file) ?? [file]);

  return [...sorted, ...group];
};

/** Adds the files that were cleared, and takes out those that are somewhere else now. */
export const clearFiles = (cleared: Cleared, places: readonly PlacedFile[]): Cleared => {
  const changed = places.filter((placed) => !placed.following);
  const moved = new Set(changed.map(keyOf));
  const left = cleared.filter((file) => !moved.has(keyOf(file)));

  const added = places.flatMap(({ path, deleted, place, changes }) =>
    place === 'cleared' && changes
      ? [
          {
            path,
            deleted,
            print: printOf(changes),
            ...(changes.content === undefined ? {} : { content: changes.content }),
          },
        ]
      : [],
  );

  return [...left, ...added];
};
