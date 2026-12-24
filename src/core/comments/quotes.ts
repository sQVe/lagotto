import { Schema } from 'effect';

import type { LineRange, Lines } from '../lineRanges.ts';
import type { Characters } from '../review.ts';
import { charactersOf, findText, placesOf, textOf } from './characters.ts';

/** The lines of both versions of a file. */
export type Versions = Readonly<Record<Version, readonly string[]>>;

interface Fit {
  /** How many lines with words around it are the same. */
  readonly words: number;
  /** How far it is from the first place, and how much its length differs. */
  readonly distance: number;
}

interface Match extends Fit {
  readonly start: number;
}

interface Guess extends Match {
  readonly end: number;
}

interface Found {
  readonly range: LineRange;
  readonly isSame: boolean;
  /** The characters it is about, while they are the same. */
  readonly characters?: Characters;
}

export const Version = Schema.Literals(['old', 'new']);

type Version = typeof Version.Type;

const LineNumber = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1));
const Code = Schema.Array(Schema.String).check(Schema.isMinLength(1));

/** Some lines of one version as they were when somebody commented on them. */
export const Quote = Schema.Struct({
  side: Version,
  line: LineNumber,
  code: Code,
  /** Where it starts in the first line, when that is not at its start. */
  from: Schema.optionalKey(Schema.Int),
  /** Where it ends in the last line, when that is not at its end. */
  to: Schema.optionalKey(Schema.Int),
  /** The same as `rival`, for the other lines that had the same characters. */
  textRival: Schema.optionalKey(Schema.Int),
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

const wantedWords = 8;
/** How many of those lines are enough to be sure, when most of them have changed. */
const enoughWords = 2;
const longestContext = 25;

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

/** How many lines around the most similar of the other places with the same text were the same. */
const findTextRival = (quote: Quote, lines: readonly string[]) => {
  let rival = 0;

  for (const { first, last } of placesOf(quote, lines)) {
    if (first !== quote.line - 1) {
      const words = wordsBefore(quote, lines, first) + wordsAfter(quote, lines, last + 1);

      rival = Math.max(rival, words);
    }
  }

  return rival;
};

/** Leaves out what is before the first character and after the last one, unless nothing is left. */
const cutQuotes = (
  quotes: readonly Quote[],
  versions: Versions,
  [from, to]: Characters,
): readonly Quote[] => {
  const parts = quotes.map((quote, index) => {
    const isLast = index === quotes.length - 1;
    const length = quote.code.at(-1)?.length ?? 0;
    const start = index === 0 && from > 0 ? { from } : {};
    const end = isLast && to < length ? { to } : {};

    return { ...quote, ...start, ...end };
  });

  const isEmpty = parts.some((part) => charactersOf(part) !== undefined && textOf(part) === '');

  if (isEmpty) {
    return quotes;
  }

  return parts.map((part): Quote => {
    const textRival = charactersOf(part) && findTextRival(part, versions[part.side]);

    return textRival === undefined ? part : Object.assign(part, { textRival });
  });
};

/** Quotes the lines of a comment. The last quote is the one that the comment is under. */
export const quoteLines = (
  versions: Versions,
  lines: Lines,
  under: Version,
  characters?: Characters,
): readonly Quote[] => {
  const sides = under === 'new' ? (['old', 'new'] as const) : (['new', 'old'] as const);

  const quotes = sides
    .flatMap((side) => lines[side].map((range) => quoteRange(side, versions[side], range)))
    .filter(({ code }) => code.length > 0);

  return characters ? cutQuotes(quotes, versions, characters) : quotes;
};

const isBetter = (one: Fit, other: Fit | undefined) => {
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
  const isInContext = best.words > 0 && best.words >= Math.min(enoughWords, known / 2);
  const isWhole = best.words === known && starts.length >= copies;
  // Another copy can have as much of the same code around it as it had at first.
  const isOwn = copies === 1 || best.words > rival || isWhole;
  const whole = [...before, ...code, ...after];
  const isUntouched = isAt(lines, whole, line - 1 - before.length);

  if (isInContext && isOwn) {
    return best.start;
  }

  return isUntouched ? line - 1 : undefined;
};

/** How many lines more than before can have taken the place of the quoted ones. */
const longestGrowth = 50;
/** How many ends to try for each start, so that a file that repeats itself stays fast. */
const triedEnds = 100;

/** The ends of what can have taken the place of the quoted lines, for each start in a file. */
const endsOf = (quote: Quote, lines: readonly string[]) => {
  const below = Array.from(lines.keys()).filter((end) => wordsAfter(quote, lines, end) > 0);
  let first = 0;

  /** Give the starts from the top down. */
  return (start: number): readonly number[] => {
    while ((below[first] ?? Infinity) < start) {
      first++;
    }

    const usual = Math.min(start + quote.code.length, lines.length);
    const near = below.slice(first, first + triedEnds);

    return [usual, ...near.filter((end) => end <= usual + longestGrowth)];
  };
};

/** The place between the most of the code that was above and below, or the nearest when unclear. */
const guessPlace = (quote: Quote, lines: readonly string[]): Guess | undefined => {
  const { line, code, rival } = quote;
  const endsAfter = endsOf(quote, lines);
  let best: Guess | undefined;

  for (let start = 0; start <= lines.length; start++) {
    const above = wordsBefore(quote, lines, start);
    const ends = endsAfter(start);

    for (const end of above > 0 ? ends : ends.slice(0, 1)) {
      const words = above + wordsAfter(quote, lines, end);
      const growth = Math.abs(end - start - code.length);
      const guess = { start, end, words, distance: Math.abs(start + 1 - line) + 2 * growth };
      // The other copies had this much too, so more of it says nothing about which one it is.
      const isClear = Math.max(words, best?.words ?? 0) > rival;
      const isNearer = guess.distance < (best?.distance ?? Infinity);
      const isBest = isClear ? isBetter(guess, best) : isNearer;

      best = words > 0 && isBest ? guess : best;
    }
  }

  return best;
};

/** Where code is that has always been in the file once, unless other code took its place. */
const findOnly = (quote: Quote, lines: readonly string[], guess: Guess | undefined) => {
  const { code, copies } = quote;
  const [start, ...others] = startsOf(lines, code);
  const isOnly = copies === 1 && others.length === 0 && code.some(hasWord);

  if (start === undefined || !isOnly) {
    return undefined;
  }

  if (!guess) {
    return start;
  }

  const isAround = guess.start <= start && start + code.length <= guess.end;
  const isReplaced = guess.end > guess.start && guess.words > wordsAround(quote, lines, start);

  return isAround || !isReplaced ? start : undefined;
};

const sameAt = (quote: Quote, start: number): Found => {
  const characters = charactersOf(quote);
  const range = [start + 1, start + quote.code.length] as const;

  return { range, isSame: true, ...(characters ? { characters } : {}) };
};

/** Whether a side of a guess is new code, while the characters were in the code there before. */
const isDoubtful = (quote: Quote, lines: readonly string[], { start, end }: Guess) => {
  const { before, after } = quote;
  const above = wordsBefore(quote, lines, start) === 0 ? placesOf(quote, before) : [];
  const below = wordsAfter(quote, lines, end) === 0 ? placesOf(quote, after) : [];

  return above.length + below.length > 0;
};

/** Finds the characters of a quote in the lines that seem to have taken its place. */
const findCharacters = (
  quote: Quote,
  lines: readonly string[],
  guess: Guess,
): Found | undefined => {
  const isRival = guess.words <= (quote.textRival ?? 0);

  // The same characters beside it, or in a similar place, can have come here instead.
  if (!charactersOf(quote) || isRival || isDoubtful(quote, lines, guess)) {
    return undefined;
  }

  const text = findText(quote, lines.slice(guess.start, guess.end));

  return (
    text && {
      range: [guess.start + text.first + 1, guess.start + text.last + 1],
      isSame: true,
      characters: text.characters,
    }
  );
};

/** Finds a quote in the lines that seem to have taken its place, when it is still there. */
const findWithin = (quote: Quote, lines: readonly string[], guess: Guess): Found | undefined => {
  const { code, copies } = quote;
  const { start, end } = guess;
  const starts = startsOf(lines, code);
  const own = starts.find((copy) => copy >= start && copy + code.length <= end);
  const isComplete = copies > 1 && starts.length >= copies;

  if (own !== undefined) {
    // Only the code around it changed, unless a copy is gone. Then this can be another one.
    return isComplete ? sameAt(quote, own) : undefined;
  }

  return findCharacters(quote, lines, guess);
};

/** Finds a quote in the file as it is now, or the lines that took its place. */
export const findQuote = (quote: Quote, lines: readonly string[]): Found => {
  const { line, code } = quote;
  const certain = findSame(quote, lines);
  const guess = certain === undefined ? guessPlace(quote, lines) : undefined;
  const same = certain ?? findOnly(quote, lines, guess);

  if (same !== undefined) {
    return sameAt(quote, same);
  }

  const within = guess && findWithin(quote, lines, guess);

  if (within) {
    return within;
  }

  const start = guess?.start ?? Math.max(0, Math.min(line, lines.length) - 1);
  const end = guess?.end ?? Math.min(start + code.length, lines.length);
  const above = Math.max(1, start);

  // Without anything in its place, the comment stays at the line above.
  return { range: end > start ? [start + 1, end] : [above, above], isSame: false };
};
