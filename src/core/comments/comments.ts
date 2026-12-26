import { Schema } from 'effect';

import { addLines, noLines } from '../lineRanges.ts';
import type { LineRange, Lines } from '../lineRanges.ts';
import { noFile } from '../review.ts';
import type { Characters, ShownComment } from '../review.ts';
import { savedFormat } from '../savedFile/format.ts';
import { charactersOf, textOf } from './characters.ts';
import { findQuote, Quote } from './quotes.ts';
import type { Versions } from './quotes.ts';

interface Placed {
  readonly range: LineRange;
  readonly characters?: Characters;
}

const Quotes = Schema.Array(Quote).check(Schema.isMinLength(1));

const SavedComment = Schema.Struct({
  id: Schema.String,
  path: Schema.String,
  /** What the file was called before a rename, so that another one does not hide the comment. */
  from: Schema.optionalKey(Schema.String),
  /** The lines it is about. The last quote is the one that the comment is under. */
  quotes: Quotes,
  text: Schema.String,
});

export type SavedComment = typeof SavedComment.Type;

const SavedComments = Schema.Struct({ comments: Schema.Array(SavedComment) });

export type SavedComments = typeof SavedComments.Type;

const version = 1;

export const commentsFormat = savedFormat<SavedComments>(
  version,
  new Map([[version, SavedComments]]),
);

const isEmpty = ({ text }: SavedComment) => text.trim() === '';

/** Saves the text of comments, and removes those without any. What a comment is about stays. */
export const changeComments = (
  { comments }: SavedComments,
  changes: readonly SavedComment[],
): SavedComments => {
  const known = new Map(comments.map((comment) => [comment.id, comment]));

  for (const change of changes) {
    if (isEmpty(change)) {
      known.delete(change.id);
    } else {
      known.set(change.id, { ...(known.get(change.id) ?? change), text: change.text });
    }
  }

  return { comments: [...known.values()] };
};

const linesOf = (side: Quote['side'], range: LineRange): Lines => ({ ...noLines, [side]: [range] });

/** The characters of all quotes together, unless their order changed. */
const joinCharacters = (quotes: SavedComment['quotes'], placed: readonly Placed[]) => {
  const isCut = placed.some(({ characters }) => characters !== undefined);

  const isInOrder = placed.every(
    ({ range }, index) => range[0] > (placed[index - 1]?.range[1] ?? 0),
  );

  if (!isCut || !isInOrder) {
    return {};
  }

  const from = placed[0]?.characters?.[0] ?? 0;
  const lengthOfLast = quotes.at(-1)?.code.at(-1)?.length ?? 0;
  const to = placed.at(-1)?.characters?.[1] ?? lengthOfLast;

  return { characters: [from, to] as const };
};

/**
 * Where a comment is now, and the code it was about when that changed. Without the file, the lines
 * are those it was about at first.
 */
export const placeComment = (
  { quotes }: SavedComment,
  versions: Versions | undefined,
): {
  readonly lines: Lines;
  readonly characters?: Characters;
  readonly under: Quote['side'];
  readonly was?: readonly string[];
} => {
  const found = quotes.map((quote) => {
    const { side, line, code } = quote;

    if (!versions) {
      const range = [line, line + code.length - 1] as const;
      const characters = charactersOf(quote);

      return { under: side, range, isSame: true, ...(characters ? { characters } : {}) };
    }

    const other: Quote['side'] = side === 'old' ? 'new' : 'old';
    const isGone = versions[side].length === 0 && versions[other].length > 0;

    // A file that was deleted since has only its old lines to show the comment at.
    const under = isGone ? other : side;
    const place = findQuote(quote, versions[under]);

    return { ...place, under, isSame: place.isSame && !isGone };
  });

  const isChanged = found.some(({ isSame }) => !isSame);

  return {
    lines: addLines(...found.map(({ under, range }) => linesOf(under, range))),
    under: found.at(-1)?.under ?? 'new',
    ...(isChanged ? { was: quotes.map(textOf) } : joinCharacters(quotes, found)),
  };
};

/** What is left to say about a comment whose file has left the review. */
export const withoutFile = (comment: SavedComment): typeof ShownComment.Type => {
  const { id, path, quotes, text } = comment;

  return {
    id,
    index: noFile,
    path,
    text,
    ...placeComment(comment, undefined),
    was: quotes.map(textOf),
  };
};
