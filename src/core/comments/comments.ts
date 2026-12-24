import { Schema } from 'effect';

import { addLines, noLines } from '../lineRanges.ts';
import type { LineRange, Lines } from '../lineRanges.ts';
import { savedFormat } from '../savedFile/format.ts';
import { findQuote, Quote } from './quotes.ts';
import type { Versions } from './quotes.ts';

const Quotes = Schema.Array(Quote).check(Schema.isMinLength(1));

const SavedComment = Schema.Struct({
  id: Schema.String,
  path: Schema.String,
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

/**
 * Where a comment is now, and the code it was about when that changed. Without the file, the lines
 * are those it was about at first.
 */
export const placeComment = (
  { quotes }: SavedComment,
  versions: Versions | undefined,
): {
  readonly lines: Lines;
  readonly under: Quote['side'];
  readonly was?: readonly string[];
} => {
  const found = quotes.map((quote) => {
    const { side, line, code } = quote;

    const { range, isSame } = versions
      ? findQuote(quote, versions[side])
      : { range: [line, line + code.length - 1] as const, isSame: true };

    return { lines: linesOf(side, range), isSame };
  });

  const isChanged = found.some(({ isSame }) => !isSame);

  return {
    lines: addLines(...found.map(({ lines }) => lines)),
    under: quotes.at(-1)?.side ?? 'new',
    ...(isChanged ? { was: quotes.map(({ code }) => code.join('\n')) } : {}),
  };
};
