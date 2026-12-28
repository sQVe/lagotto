import { Schema, SchemaGetter } from 'effect';

import { addLines, noLines } from '../lineRanges.ts';
import type { LineRange, Lines } from '../lineRanges.ts';
import { noFile } from '../review.ts';
import type { Characters, ConfirmedComment, ShownComment } from '../review.ts';
import { savedFormat } from '../savedFile/format.ts';
import { charactersOf, textOf } from './characters.ts';
import { addInOrder } from './order.ts';
import { findQuote, Quote } from './quotes.ts';
import type { Versions } from './quotes.ts';

export type Change = SavedComment & {
  readonly before?: string | undefined;
  readonly editor?: string;
  readonly split?: string | undefined;
  readonly prior?: readonly string[] | undefined;
};

interface Placed {
  readonly range: LineRange;
  readonly characters?: Characters;
}

const Quotes = Schema.Array(Quote).check(Schema.isMinLength(1));

const inFile = {
  path: Schema.String,
  /** What the file was called before a rename, so that another one does not hide the comment. */
  from: Schema.optionalKey(Schema.String),
};

const inLines = {
  ...inFile,
  /** The lines it is about. The last quote is the one that the comment is under. */
  quotes: Quotes,
};

const AboutLines = Schema.Struct({ kind: Schema.tag('lines'), ...inLines });

type AboutLines = typeof AboutLines.Type;

const written = { id: Schema.String, text: Schema.String };

const SavedComment = Schema.Struct({
  ...written,
  about: Schema.Union([
    Schema.Struct({ kind: Schema.tag('review') }),
    Schema.Struct({ kind: Schema.tag('file'), ...inFile }),
    AboutLines,
  ]),
});

export type SavedComment = typeof SavedComment.Type;

const SavedComments = Schema.Struct({ comments: Schema.Array(SavedComment) });

export type SavedComments = typeof SavedComments.Type;

/** The format from when every comment was about lines. */
const LinesComments = Schema.Struct({
  comments: Schema.Array(Schema.Struct({ ...written, ...inLines })),
}).pipe(
  Schema.decodeTo(SavedComments, {
    decode: SchemaGetter.transform(({ comments }) => ({
      comments: comments.map(({ id, text, ...lines }) => ({
        id,
        text,
        about: { kind: 'lines' as const, ...lines },
      })),
    })),
    encode: SchemaGetter.forbidden(() => 'Comments are only saved in the newest format.'),
  }),
);

const version = 2;

// Nobody can write the comments again, so an old format stays readable.
export const commentsFormat = savedFormat<SavedComments>(
  version,
  new Map<number, Schema.Decoder<SavedComments>>([
    [version, SavedComments],
    [1, LinesComments],
  ]),
);

const expectedTexts = ({ before, prior = [], text }: Change, retried: boolean) =>
  retried ? [...prior, text] : [before, ...prior, text];

export const changeComments = (
  saved: SavedComments,
  changes: readonly Change[],
  order: string[],
): { saved: SavedComments; confirmed: readonly (typeof ConfirmedComment.Type)[] } => {
  let { comments } = saved;

  const confirmed = changes.map((change) => {
    const { id: original, text, about, editor = original, split } = change;
    const retried = comments.find((one) => one.id === split);
    const id = retried?.id ?? original;
    const index = comments.findIndex((comment) => comment.id === id);
    const current = comments[index];
    const empty = text.trim() === '';

    const expected = expectedTexts(change, retried !== undefined);

    if (current && !expected.includes(current.text)) {
      if (empty) {
        return { id: editor, target: id, text: null, refused: true as const };
      }

      const target = retried ? crypto.randomUUID() : (split ?? crypto.randomUUID());

      order.splice(order.indexOf(id) + 1, 0, target);
      comments = comments.toSpliced(index + 1, 0, { ...current, id: target, text });

      return { id: editor, target, text };
    }

    if (empty) {
      comments = comments.filter((comment) => comment.id !== id);
    } else if (current) {
      comments = comments.toSpliced(index, 1, { ...current, text });
    } else {
      comments = addInOrder(comments, { id, text, about }, order);
    }

    return { id: editor, target: id, text: empty ? null : text };
  });

  return { saved: { comments }, confirmed };
};

const linesOf = (side: Quote['side'], range: LineRange): Lines => ({ ...noLines, [side]: [range] });

/** The characters of all quotes together, unless their order changed. */
const joinCharacters = (quotes: AboutLines['quotes'], placed: readonly Placed[]) => {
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
  { quotes }: Pick<AboutLines, 'quotes'>,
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

  const ownLines = quotes.flatMap((quote, index) => {
    const place = found[index];

    return place && quote.side === 'new' ? [{ quote, place }] : [];
  });

  // The old lines are those of the base, which can differ while nobody changed the file.
  const isFileSame = ownLines.length > 0 && ownLines.every(({ place }) => place.isSame);
  const isSame = found.every((place) => place.isSame);
  const isBaseOther = isFileSame && !isSame;
  const about = isBaseOther ? ownLines.map(({ quote }) => quote) : quotes;
  const placed = isBaseOther ? ownLines.map(({ place }) => place) : found;
  const isChanged = !isSame && !isFileSame;

  return {
    lines: addLines(...placed.map(({ under, range }) => linesOf(under, range))),
    under: placed.at(-1)?.under ?? 'new',
    ...(isChanged ? { was: quotes.map(textOf) } : joinCharacters(about, placed)),
  };
};

/**
 * A comment as the page shows it. Without the versions of its file, its lines are those it was about
 * at first.
 */
export const showComment = (
  { id, text, about }: SavedComment,
  index: number | undefined,
  versions: Versions | undefined,
): typeof ShownComment.Type => {
  if (about.kind === 'review') {
    return { kind: 'review', id, text };
  }

  const file = index === undefined ? { index: noFile, path: about.path } : { index };

  if (about.kind === 'file') {
    return { kind: 'file', id, text, ...file };
  }

  // The code is out of reach with its file, so say what it was.
  const was = index === undefined ? { was: about.quotes.map(textOf) } : {};

  return { kind: 'lines', id, text, ...file, ...placeComment(about, versions), ...was };
};
