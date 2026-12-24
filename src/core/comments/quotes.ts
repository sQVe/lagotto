import { Schema } from 'effect';

import type { LineRange, Lines } from '../lineRanges.ts';

/** The lines of both versions of a file. */
export type Versions = Readonly<Record<Version, readonly string[]>>;

interface Match {
  readonly start: number;
  readonly words: number;
  readonly distance: number;
}

export const Version = Schema.Literals(['old', 'new']);

type Version = typeof Version.Type;

/** Some lines of one version as they were when somebody commented on them. */
export const Quote = Schema.Struct({
  side: Version,
  line: Schema.Int,
  code: Schema.Array(Schema.String),
  before: Schema.Array(Schema.String),
  after: Schema.Array(Schema.String),
  /** How many places in the file had the same code, with this one. */
  copies: Schema.Int,
  /** How many lines with words around the most similar of the others were the same as here. */
  rival: Schema.Int,
});

export type Quote = typeof Quote.Type;

const word = /[\p{L}\p{N}]/u;

const hasWord = (line: string) => word.test(line);

const wantedWords = 3;
const longestContext = 10;

/** The nearest lines, until there are enough with words. Braces alone say little about a place. */
const contextOf = (nearestFirst: readonly string[]) => {
  const context: string[] = [];
  let words = 0;

  for (const line of nearestFirst.slice(0, longestContext)) {
    context.push(line);
    words += Number(hasWord(line));

    if (words === wantedWords) {
      break;
    }
  }

  return context;
};

const isAt = (lines: readonly string[], code: readonly string[], start: number) =>
  code.every((line, index) => lines[start + index] === line);

const startsOf = (lines: readonly string[], code: readonly string[]) =>
  Array.from(lines.keys()).filter((start) => isAt(lines, code, start));

/** How many lines with words are the same, from the nearest one up to the first that differs. */
const countSame = (
  context: readonly string[],
  lineAt: (distance: number) => string | undefined,
) => {
  const differs = context.findIndex((line, distance) => lineAt(distance) !== line);
  const same = differs === -1 ? context : context.slice(0, differs);

  return same.filter(hasWord).length;
};

const wordsBefore = ({ before }: Quote, lines: readonly string[], start: number) =>
  countSame(before.toReversed(), (distance) => lines[start - 1 - distance]);

const wordsAfter = ({ after }: Quote, lines: readonly string[], end: number) =>
  countSame(after, (distance) => lines[end + distance]);

const wordsAround = (quote: Quote, lines: readonly string[], start: number) =>
  wordsBefore(quote, lines, start) + wordsAfter(quote, lines, start + quote.code.length);

const quoteRange = (side: Version, lines: readonly string[], [from, to]: LineRange): Quote => {
  const code = lines.slice(from - 1, to);
  const linesBefore = lines.slice(Math.max(0, from - 1 - longestContext), from - 1);
  const starts = startsOf(lines, code);

  const quote = {
    side,
    line: from,
    code,
    before: contextOf(linesBefore.toReversed()).toReversed(),
    after: contextOf(lines.slice(to, to + longestContext)),
    copies: starts.length,
    rival: 0,
  };

  let rival = 0;

  for (const start of starts) {
    if (start !== from - 1) {
      rival = Math.max(rival, wordsAround(quote, lines, start));
    }
  }

  return { ...quote, rival };
};

/** Quotes the lines of a comment. The last quote is the one that the comment is under. */
export const quoteLines = (versions: Versions, lines: Lines, under: Version): readonly Quote[] => {
  const sides = under === 'new' ? (['old', 'new'] as const) : (['new', 'old'] as const);

  return sides
    .flatMap((side) => lines[side].map((range) => quoteRange(side, versions[side], range)))
    .filter(({ code }) => code.length > 0);
};

const isBetter = (one: Match, other: Match | undefined) => {
  if (!other || one.words !== other.words) {
    return one.words > (other?.words ?? -1);
  }

  return one.distance < other.distance;
};

/** The place with the most of the code that was around the quote, or the nearest of those. */
const bestOf = (
  { line }: Quote,
  starts: Iterable<number>,
  wordsAt: (start: number) => number,
): Match | undefined => {
  let best: Match | undefined;

  for (const start of starts) {
    const match = { start, words: wordsAt(start), distance: Math.abs(start + 1 - line) };

    best = isBetter(match, best) ? match : best;
  }

  return best;
};

/** Where the same code is, or nothing when that is not certain. */
const findSame = (quote: Quote, lines: readonly string[]) => {
  const { line, code, before, after, copies, rival } = quote;
  const starts = startsOf(lines, code);

  const best = bestOf(quote, starts, (start) => wordsAround(quote, lines, start));

  if (!best) {
    return undefined;
  }

  const known = [...before, ...after].filter(hasWord).length;
  const isInContext = best.words > 0 && best.words * 2 >= known;
  // With fewer copies left, the commented one can be the one that is gone.
  const isOther = starts.length < copies && best.words <= rival;
  const isKnown = isInContext && !isOther;
  const isStillOnly = copies === 1 && starts.length === 1 && code.some(hasWord);
  const whole = [...before, ...code, ...after];
  const isUntouched = isAt(lines, whole, line - 1 - before.length);

  if (isKnown || isStillOnly) {
    return best.start;
  }

  return isUntouched ? line - 1 : undefined;
};

/** How many lines more than before can have taken the place of the quoted ones. */
const longestGrowth = 50;

/** The lines that took the place of the quoted ones, or the line above when none did. */
const guessRange = (quote: Quote, lines: readonly string[]): LineRange => {
  const { line, code } = quote;
  const above = bestOf(quote, lines.keys(), (start) => wordsBefore(quote, lines, start));
  const below = bestOf(quote, lines.keys(), (end) => wordsAfter(quote, lines, end));
  const last = Math.max(0, lines.length - 1);
  let start = Math.min(line - 1, last);
  let end = Math.min(start + code.length, lines.length);

  if (above && above.words > 0) {
    const room = Array.from({ length: code.length + longestGrowth }, (_, size) => size);

    const size = room.find((lineCount) => wordsAfter(quote, lines, above.start + lineCount) > 0);

    start = above.start;
    end = start + Math.min(size ?? code.length, lines.length - start);
  } else if (below && below.words > 0) {
    end = below.start;
    start = Math.max(0, end - code.length);
  }

  return end > start ? [start + 1, end] : [Math.max(1, start), Math.max(1, start)];
};

/** Finds a quote in the file as it is now. */
export const findQuote = (
  quote: Quote,
  lines: readonly string[],
): { readonly range: LineRange; readonly isSame: boolean } => {
  const start = findSame(quote, lines);

  return start === undefined
    ? { range: guessRange(quote, lines), isSame: false }
    : { range: [start + 1, start + quote.code.length], isSame: true };
};
