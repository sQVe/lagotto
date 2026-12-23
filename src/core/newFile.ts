import { Buffer } from 'node:buffer';

import { Effect, FileSystem } from 'effect';
import type { PlatformError } from 'effect';

import { indexOldFile } from './oldFile.ts';
import { fillFrom } from './snapshot.ts';
import { eachLine } from './whitespace.ts';

/** Some of a new file: lines of the old one, from the first to before the last, or text of its own. */
export type Piece = { readonly from: number; readonly to: number } | { readonly bytes: Buffer };

const range = /^@@ -(\d+)(?:,(\d+))? /u;

/** Lists what a new file is made of, from the patch that turns the old file into it. */
export const piecesOf = (patch: Buffer, oldLines: number): readonly Piece[] => {
  const pieces: Piece[] = [];
  /** The next old line that is not used yet. */
  let line = 1;
  let inHunk = false;
  let isAdded = false;

  const keepTo = (to: number) => {
    const last = pieces.at(-1);

    if (last && 'to' in last && last.to === line) {
      pieces[pieces.length - 1] = { from: last.from, to };
    } else if (to > line) {
      pieces.push({ from: line, to });
    }

    line = to;
  };

  const endWithoutNewline = () => {
    const last = pieces.at(-1);

    if (isAdded && last && 'bytes' in last) {
      pieces[pieces.length - 1] = { bytes: last.bytes.subarray(0, -1) };
    }
  };

  eachLine(patch, (text) => {
    const marker = String.fromCharCode(text[0] ?? 0);

    if (marker === '@') {
      const [, start = '1', count] = range.exec(text.toString('latin1')) ?? [];

      // An empty range names the line before it.
      keepTo(Number(start) + Number(count === '0'));
      inHunk = true;
    } else if (inHunk && marker === '\\') {
      endWithoutNewline();
    } else if (inHunk && marker === '+') {
      pieces.push({ bytes: text.subarray(1) });
    } else if (inHunk && marker === '-') {
      line++;
    } else if (inHunk) {
      keepTo(line + 1);
    }

    isAdded = marker === '+';
  });

  keepTo(oldLines + 1);

  return pieces;
};

const copySize = 1_048_576;

/** Writes a new file and says where each of its lines starts, and where the last one ends. */
export const writeNewFile: (
  old: { readonly path: string; readonly starts: readonly number[] },
  target: string,
  patch: Buffer,
) => Effect.Effect<readonly number[], PlatformError.PlatformError, FileSystem.FileSystem> =
  Effect.fn('writeNewFile')(function* ({ path, starts }, target, patch) {
    const fs = yield* FileSystem.FileSystem;
    const source = yield* fs.open(path, { flag: 'r' });
    const output = yield* fs.open(target, { flag: 'w' });
    const lines = indexOldFile([]);

    const write = (bytes: Buffer) => {
      lines.push(bytes);

      return output.writeAll(bytes);
    };

    for (const piece of piecesOf(patch, starts.length - 1)) {
      if ('bytes' in piece) {
        yield* write(piece.bytes);

        continue;
      }

      const end = starts[piece.to - 1] ?? 0;

      for (let start = starts[piece.from - 1] ?? 0; start < end; start += copySize) {
        const bytes = Buffer.alloc(Math.min(copySize, end - start));

        yield* fillFrom(source, bytes, start);
        yield* write(bytes);
      }
    }

    return lines.finish().starts;
  }, Effect.scoped);
