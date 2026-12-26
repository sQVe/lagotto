import { Buffer } from 'node:buffer';

import { addLines, noLines, removeLines } from '../../lineRanges.ts';
import type { LineRange } from '../../lineRanges.ts';
import { quoteName } from '../capture.ts';
import { splitHunks } from './sections.ts';

/** Lines of the new version that have to be in the diff, because comments are about them. */
export interface CommentedFile {
  readonly path: string;
  /** The lines of each comment. */
  readonly lines: readonly LineRange[];
}

interface Hunk {
  readonly old: number;
  readonly next: number;
  readonly removed: number;
  readonly added: number;
  readonly heading: string;
  readonly body: Buffer;
}

interface NewVersion {
  readonly object: string;
  readonly mode: string;
}

/** As many lines around a comment as Git shows around an edit. */
const around = 3;

const ranges = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@([^\n]*)\n/u;

const readHunk = (part: Buffer): Hunk => {
  const text = part.toString('latin1', 0, part.indexOf('\n') + 1);
  const [line = '', old, removed = '1', next, added = '1', heading = ''] = ranges.exec(text) ?? [];

  // An empty Git range names the line before the insertion point.
  return {
    old: Number(old) + Number(removed === '0'),
    next: Number(next) + Number(added === '0'),
    removed: Number(removed),
    added: Number(added),
    heading,
    body: part.subarray(line.length),
  };
};

const writeRange = (first: number, count: number) => first - Number(count === 0) + ',' + count;

const writeHunk = ({ old, next, removed, added, heading, body }: Hunk) => {
  const places = '-' + writeRange(old, removed) + ' +' + writeRange(next, added);

  return Buffer.concat([Buffer.from('@@ ' + places + ' @@' + heading + '\n', 'latin1'), body]);
};

/** The lines of a file with their endings. */
const linesIn = (content: Buffer): string[] =>
  content.toString('latin1').match(/[^\n]*\n|[^\n]+$/gu) ?? [];

const writeContext = (lines: readonly string[]) => {
  const text = lines.map((line) => ' ' + line).join('');
  const ending = text.endsWith('\n') ? '' : '\n\\ No newline at end of file\n';

  return Buffer.from(text + ending, 'latin1');
};

/** Makes one hunk of those that follow each other without a line between them. */
const joinHunks = (hunks: readonly Hunk[]) => {
  const joined: Hunk[] = [];

  for (const hunk of hunks) {
    const last = joined.at(-1);

    if (last && last.next + last.added === hunk.next) {
      joined[joined.length - 1] = {
        ...last,
        removed: last.removed + hunk.removed,
        added: last.added + hunk.added,
        body: Buffer.concat([last.body, hunk.body]),
      };
    } else {
      joined.push(hunk);
    }
  }

  return joined;
};

const newRange = ({ next, added }: Hunk): LineRange[] =>
  added > 0 ? [[next, next + added - 1]] : [];

/** Adds the lines of a file that comments are about to its diff, with those around them. */
export const addCommented = (
  part: Buffer,
  { lines, content }: Pick<CommentedFile, 'lines'> & { readonly content: Buffer },
): Buffer => {
  const { head, hunks } = splitHunks(part);
  const edited = hunks.map(readHunk);
  const all = linesIn(content);

  const wanted = lines
    .filter(([from, to]) => from >= 1 && to <= all.length)
    .map(([from, to]): LineRange => [
      Math.max(1, from - around),
      Math.min(all.length, to + around),
    ]);

  const shown = { ...noLines, new: edited.flatMap(newRange) };
  const missing = removeLines(addLines({ ...noLines, new: wanted }), shown);

  const added = missing.new.map(([from, to]): Hunk => {
    const above = edited.findLast(({ next }) => next <= from);
    const moved = above ? above.old + above.removed - above.next - above.added : 0;
    const count = to - from + 1;

    return {
      old: from + moved,
      next: from,
      removed: count,
      added: count,
      heading: '',
      body: writeContext(all.slice(from - 1, to)),
    };
  });

  const sorted = [...edited, ...added].toSorted((one, other) => one.next - other.next);

  const written = joinHunks(sorted).map(writeHunk);

  return Buffer.concat([Buffer.from(head, 'latin1'), ...written]);
};

/** The lines above the hunks that name both versions of a file, whose content is the same. */
export const versionNames = (
  { from, path }: { readonly from: string; readonly path: string },
  { object, mode }: NewVersion,
): Buffer => {
  const ids = object + '..' + object + ' ' + mode;
  const names = '--- ' + quoteName('a/' + from) + '\n+++ ' + quoteName('b/' + path);

  return Buffer.from('index ' + ids + '\n' + names + '\n', 'latin1');
};

/** The start of the diff of a file without any edits. */
export const uneditedHead = (path: string, version: NewVersion): Buffer => {
  const names = quoteName('a/' + path) + ' ' + quoteName('b/' + path);

  return Buffer.concat([
    Buffer.from('diff --git ' + names + '\n', 'latin1'),
    versionNames({ from: path, path }, version),
  ]);
};
