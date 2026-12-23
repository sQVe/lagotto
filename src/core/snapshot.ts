import { Buffer } from 'node:buffer';

import { Effect } from 'effect';
import type { FileSystem, PlatformError } from 'effect';

import type { Slice } from './pager.ts';
import { ReviewError } from './review.ts';

/** The pages of one file in one diff. */
interface Pages {
  readonly first: number;
  readonly pages: readonly number[];
}

/** An open file, as far as it is read. */
export type Readable = Pick<FileSystem.File, 'read'>;

/** What Git wrote when the review opened. Later edits of the working files do not reach it. */
export interface Snapshot {
  readonly slices: readonly Slice[];
  /** The file that holds the patch of a page. */
  readonly fileOf: (page: number) => Readable;
}

type Failure = PlatformError.PlatformError | ReviewError;

const readChunkSize = 65_536;

export const fillFrom: (
  file: Readable,
  into: Uint8Array,
  offset: number,
) => Effect.Effect<number, PlatformError.PlatformError> = Effect.fn('fillFrom')(
  function* (file, into, offset) {
    let filled = 0;

    while (filled < into.length) {
      const position = BigInt(offset + filled);
      const read = yield* file.read(into.subarray(filled), { position });

      if (read === 0) {
        break;
      }

      filled += read;
    }

    return filled;
  },
);

const readSpan = Effect.fn('readSpan')(function* (
  snapshot: Readable,
  { offset, size }: Slice['spans'][number],
) {
  if (size <= 0) {
    return '';
  }

  const buffer = new Uint8Array(Math.min(size, readChunkSize));
  const decoder = new TextDecoder('utf-8');
  const chunks: string[] = [];
  let remaining = size;
  let position = offset;

  while (remaining > 0) {
    const targetSlice = remaining < buffer.length ? buffer.subarray(0, remaining) : buffer;
    const read = yield* snapshot.read(targetSlice, { position: BigInt(position) });

    if (read === 0) {
      break;
    }

    chunks.push(decoder.decode(targetSlice.subarray(0, read), { stream: true }));
    position += read;
    remaining -= read;
  }

  const tail = decoder.decode();

  if (tail.length > 0) {
    chunks.push(tail);
  }

  return chunks.join('');
});

export const readPage: (snapshot: Snapshot, page: number) => Effect.Effect<string, ReviewError> =
  Effect.fn('readPage')(
    function* ({ slices, fileOf }: Snapshot, page: number) {
      const slice = slices[page];

      if (!slice) {
        return yield* new ReviewError({ message: 'Unknown review page.' });
      }

      if (slice.text !== undefined) {
        return slice.text;
      }

      const parts = yield* Effect.forEach(slice.spans, (span) => readSpan(fileOf(page), span));

      const text = parts.join('');

      if (slice.additions + slice.deletions === 0) {
        return text;
      }

      const prefix =
        '@@ -' +
        slice.left +
        ',' +
        slice.deletions +
        ' +' +
        slice.right +
        ',' +
        slice.additions +
        ' @@\n';

      // Search by LF only: a multiline regex also starts lines after U+2028 and U+2029.
      const header = text.startsWith('@@ ') ? -1 : text.indexOf('\n@@ ');

      if (header === -1 && !text.startsWith('@@ ')) {
        return prefix + text;
      }

      const start = header + 1;

      const end = text.indexOf('\n', start);

      return text.slice(0, start) + prefix + (end === -1 ? '' : text.slice(end + 1));
    },
    Effect.mapError((error) => new ReviewError({ message: error.message })),
  );

/** Reads the diff of a file in the order of Git, a few whole lines at a time. */
export const eachPart: (
  snapshot: Snapshot,
  pages: Pages,
  read: (part: Buffer) => void,
) => Effect.Effect<void, Failure> = Effect.fn('eachPart')(function* (
  { slices, fileOf },
  { first, pages },
  read,
) {
  const spans = slices
    .slice(first, first + pages.length)
    .flatMap((slice) => slice.spans)
    .toSorted((one, other) => one.offset - other.offset);

  for (const { offset, size } of spans) {
    const part = Buffer.alloc(size);

    if ((yield* fillFrom(fileOf(first), part, offset)) !== size) {
      return yield* new ReviewError({ message: 'Cannot read the changes of this file.' });
    }

    read(part);
  }

  return undefined;
});

export const readPatch: (snapshot: Snapshot, pages: Pages) => Effect.Effect<Buffer, Failure> =
  Effect.fn('readPatch')(function* (snapshot, pages) {
    const parts: Buffer[] = [];

    yield* eachPart(snapshot, pages, (part) => {
      parts.push(part);
    });

    return Buffer.concat(parts);
  });
