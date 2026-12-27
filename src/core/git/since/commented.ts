import { Buffer } from 'node:buffer';

import { addLines, noLines, removeLines } from '../../lineRanges.ts';
import type { LineRange } from '../../lineRanges.ts';
import { quoteName } from '../capture.ts';
import { unchangedFile } from '../pages/pages.ts';
import { readHunk, splitHunks } from './sections.ts';
import type { HunkPlaces } from './sections.ts';

/** Lines of the new version that have to be in the diff, because comments are about them. */
export interface CommentedFile {
  readonly path: string;
  /** The lines of each comment. */
  readonly lines: readonly LineRange[];
  /** The branch deleted it, so the lines are those of the base. */
  readonly deleted?: true;
}

interface NewVersion {
  readonly object: string;
  readonly mode: string;
}

/** As many lines around a comment as Git shows around an edit. */
const around = 3;

const writeRange = (first: number, count: number) => first - Number(count === 0) + ',' + count;

const writeHunk = ({ old, next, removed, added, heading, body }: HunkPlaces) => {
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
const joinHunks = (hunks: readonly HunkPlaces[]) => {
  const joined: HunkPlaces[] = [];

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

const newRange = ({ next, added }: HunkPlaces): LineRange[] =>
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

  const added = missing.new.map(([from, to]): HunkPlaces => {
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

const header = (path: string) =>
  Buffer.from(
    'diff --git ' + quoteName('a/' + path) + ' ' + quoteName('b/' + path) + '\n',
    'latin1',
  );

/** The diff of a file without any edits, with the lines that comments are about. */
export const writeUnchanged = (
  { path, lines, content }: CommentedFile & { readonly content: Buffer },
  version: NewVersion,
): Buffer => {
  // Such as a picture, of which there is no line to show.
  if (content.length === 0 || content.includes(0)) {
    return Buffer.concat([header(path), Buffer.from(unchangedFile + '\n')]);
  }

  const head = Buffer.concat([header(path), versionNames({ from: path, path }, version)]);

  return addCommented(head, { lines, content });
};
