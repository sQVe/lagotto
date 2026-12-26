import { Schema } from 'effect';

import type { LineRange, Lines } from '../lineRanges.ts';
import type { Characters, Code as RangedCode } from '../review.ts';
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
  before: Schema.Array(Schema.String),
  after: Schema.Array(Schema.String),
  /** How many places in the file had the same code, with this one. */
  copies: Schema.Int,
  /** How many of those came before this one. */
  earlier: Schema.Int,
  /** How many lines with words around the most similar of the others were the same as here. */
  rival: Schema.Int,
  /** The same for any other place in the file, whatever code is there. */
  alike: Schema.Int,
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

/**
 * How many lines with words are the same, from the nearest one up to the first that differs. A gap
 * lets that many other lines be before each of them.
 */
const countSame = (
  context: readonly string[],
  lineAt: (distance: number) => string | undefined,
  gap: number,
) => {
  let distance = 0;
  let words = 0;

  for (const line of context) {
    const last = distance + gap;

    while (distance < last && lineAt(distance) !== line) {
      distance++;
    }

    if (lineAt(distance) !== line) {
      break;
    }

    distance++;
    words += Number(hasWord(line));
  }

  return words;
};

const wordsBefore = ({ before }: Quote, lines: readonly string[], start: number, gap = 0) =>
  countSame(before.toReversed(), (distance) => lines[start - 1 - distance], gap);

const wordsAfter = ({ after }: Quote, lines: readonly string[], end: number, gap = 0) =>
  countSame(after, (distance) => lines[end + distance], gap);

const wordsAround = (quote: Quote, lines: readonly string[], start: number) =>
  wordsBefore(quote, lines, start) + wordsAfter(quote, lines, start + quote.code.length);

/** How many lines more than before can have taken the place of the quoted ones. */
const longestGrowth = 50;
/** How many ends to try for each start, so that a file that repeats itself stays fast. */
const triedEnds = 100;
/** How many lines can have been added between two that were beside each other. */
const longestGap = 10;

/** Finds the other place with the most of the code around the quote, and says how much that is. */
const countAlike = (quote: Quote, lines: readonly string[]) => {
  const start = quote.line - 1;
  const end = start + quote.code.length;
  const below: { readonly at: number; readonly words: number }[] = [];
  let most = 0;
  let first = 0;

  for (let at = 0; at <= lines.length; at++) {
    const words = at === end ? 0 : wordsAfter(quote, lines, at);

    if (words > 0) {
      below.push({ at, words });
      most = Math.max(most, words);
    }
  }

  for (let at = 0; at <= lines.length; at++) {
    const words = at === start ? 0 : wordsBefore(quote, lines, at);

    while ((below[first]?.at ?? Infinity) < at) {
      first++;
    }

    if (words === 0) {
      continue;
    }

    const near = below
      .slice(first, first + triedEnds)
      .filter((one) => one.at <= at + quote.code.length + longestGrowth);

    most = Math.max(most, words, ...near.map((one) => words + one.words));
  }

  return most;
};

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
    earlier: starts.filter((start) => start < from - 1).length,
    rival: 0,
    alike: 0,
  };

  let rival = 0;

  for (const start of starts) {
    if (start !== from - 1) {
      rival = Math.max(rival, wordsAround(quote, lines, start));
    }
  }

  return { ...quote, rival, alike: countAlike(quote, lines) };
};

/** Leaves out what is before the first character and after the last one, unless nothing is left. */
const cutQuotes = (quotes: readonly Quote[], [from, to]: Characters): readonly Quote[] => {
  const parts = quotes.map((quote, index) => {
    const isLast = index === quotes.length - 1;
    const length = quote.code.at(-1)?.length ?? 0;
    const start = index === 0 && from > 0 ? { from } : {};
    const end = isLast && to < length ? { to } : {};

    return { ...quote, ...start, ...end };
  });

  const isEmpty = parts.some((part) => charactersOf(part) !== undefined && textOf(part) === '');

  return isEmpty ? quotes : parts;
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

  return characters ? cutQuotes(quotes, characters) : quotes;
};

/** The whole lines that a comment is about, for each of its ranges. */
export const codeAt = (versions: Versions, lines: Lines): RangedCode => {
  const read = (side: Version) =>
    lines[side].map(([first, last]) => versions[side].slice(first - 1, last));

  return { old: read('old'), new: read('new') };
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

/** The same one of several copies, counted from the top, while there are as many as before. */
const inOrder = ({ code, copies, earlier }: Quote, starts: readonly number[]) =>
  starts.length === copies && code.some(hasWord) ? starts[earlier] : undefined;

/** Where the same code is, or nothing when that is not certain. */
const findSame = (quote: Quote, lines: readonly string[], starts: readonly number[]) => {
  const { line, code, before, after, copies, rival } = quote;
  const best = bestOf(quote, starts, (start) => wordsAround(quote, lines, start));

  if (!best) {
    return undefined;
  }

  const known = [...before, ...after].filter(hasWord).length;
  const isInContext = best.words > 0 && best.words >= Math.min(enoughWords, known / 2);
  const isWhole = best.words === known && starts.length > copies;
  // Another copy can have as much of the same code around it as it had at first.
  const isOwn = copies === 1 || best.words > rival || isWhole;
  const isOnly = copies === 1 && starts.length === 1 && code.some(hasWord);
  const whole = [...before, ...code, ...after];
  const isUntouched = isAt(lines, whole, line - 1 - before.length);

  const isKnown = isInContext && isOwn;

  if (isKnown || isOnly) {
    return best;
  }

  return isUntouched ? { ...best, start: line - 1, words: known } : undefined;
};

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
  const { line, code, alike } = quote;
  const endsAfter = endsOf(quote, lines);
  let best: Guess | undefined;

  for (let start = 0; start <= lines.length; start++) {
    const above = wordsBefore(quote, lines, start);
    const ends = endsAfter(start);

    for (const end of above > 0 ? ends : ends.slice(0, 1)) {
      const words = above + wordsAfter(quote, lines, end);
      const growth = Math.abs(end - start - code.length);
      const guess = { start, end, words, distance: Math.abs(start + 1 - line) + 2 * growth };
      // Another place had this much too, so more of it says nothing about which one it is.
      const isClear = Math.max(words, best?.words ?? 0) > alike;
      const isNearer = guess.distance < (best?.distance ?? Infinity);
      const isBest = isClear ? isBetter(guess, best) : isNearer;

      best = words > 0 && isBest ? guess : best;
    }
  }

  return best;
};

/** Counts the code around a place that is still there, also when lines were added beside it. */
const wordsNear = (quote: Quote, lines: readonly string[], start: number) => {
  const end = start + quote.code.length;
  let above = 0;
  let below = 0;

  for (let added = 0; added <= longestGrowth; added++) {
    above = Math.max(above, wordsBefore(quote, lines, start - added));
    below = Math.max(below, wordsAfter(quote, lines, end + added));
  }

  return above + below;
};

/** Whether other code took the place of the quote, so that the same code elsewhere is new. */
const isReplaced = (
  quote: Quote,
  lines: readonly string[],
  start: number,
  guess: Guess | undefined,
) => {
  if (!guess || guess.end === guess.start) {
    return false;
  }

  return guess.words > quote.alike && guess.words > wordsNear(quote, lines, start);
};

const isInside = ({ code }: Quote, start: number, guess: Guess) =>
  guess.start <= start && start + code.length <= guess.end;

/** Whether the code around the quote is at another place, so that this copy is a different one. */
const isElsewhere = (
  quote: Quote,
  lines: readonly string[],
  start: number,
  guess: Guess | undefined,
) => {
  if (!guess || isInside(quote, start, guess)) {
    return false;
  }

  return guess.words > quote.alike && guess.words > wordsAround(quote, lines, start);
};

const sameAt = (quote: Quote, start: number): Found => {
  const characters = charactersOf(quote);
  const range = [start + 1, start + quote.code.length] as const;

  return { range, isSame: true, ...(characters ? { characters } : {}) };
};

/** The lines of a context that are gone from beside a place, from the nearest one. */
const goneFrom = (
  nearestFirst: readonly string[],
  beside: string | undefined,
  lines: readonly string[],
) => {
  const next = nearestFirst.findIndex((line) => hasWord(line) && line === beside);

  return next === -1
    ? nearestFirst.filter((line) => !lines.includes(line))
    : nearestFirst.slice(0, next);
};

/** Whether the characters were also in code beside the quote that is gone from there. */
const isDoubtful = (quote: Quote, lines: readonly string[], { start, end }: Guess) => {
  const above = goneFrom(quote.before.toReversed(), lines[start - 1], lines);
  const usual = lines[start + quote.code.length];

  const below = [
    ...goneFrom(quote.after, lines[end], lines),
    ...goneFrom(quote.after, usual, lines),
  ];

  return placesOf(quote, above).length + placesOf(quote, below).length > 0;
};

/** Finds the characters of a quote in the lines that seem to have taken its place. */
const findCharacters = (
  quote: Quote,
  lines: readonly string[],
  guess: Guess,
): Found | undefined => {
  const isAlike = guess.words <= quote.alike;

  // The same characters beside it, or in a similar place, can have come here instead.
  if (!charactersOf(quote) || isAlike || isDoubtful(quote, lines, guess)) {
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
const findWithin = (
  quote: Quote,
  lines: readonly string[],
  guess: Guess,
  starts: readonly number[],
): Found | undefined => {
  const { code, copies } = quote;
  const { start, end } = guess;
  const inside = starts.filter((copy) => copy >= start && copy + code.length <= end);

  const own = bestOf(quote, inside, (copy) => {
    const words = wordsAround(quote, lines, copy);

    // A copy that fits no better than another one always did says nothing.
    return words > quote.rival ? words : 0;
  })?.start;

  const isComplete = copies > 1 && starts.length >= copies;

  if (own !== undefined) {
    // Only the code around it changed, unless a copy is gone. Then this can be another one.
    return isComplete ? sameAt(quote, own) : undefined;
  }

  // The whole line went elsewhere, so what is here only looks like a part of it.
  if (starts.length >= copies) {
    return undefined;
  }

  return findCharacters(quote, lines, guess);
};

/** Whether the order of the copies says nothing, because the code around them moved or is gone. */
const isReordered = (
  quote: Quote,
  lines: readonly string[],
  ordered: number,
  starts: readonly number[],
) => {
  const enough = Math.max(quote.rival, wordsAround(quote, lines, ordered));
  const hasContext = [...quote.before, ...quote.after].some(hasWord);
  const isAlone = hasContext && wordsNear(quote, lines, ordered) === 0;

  return isAlone || starts.some((start) => wordsAround(quote, lines, start) > enough);
};

/** Where the quoted code itself is, unless other code seems to have taken its place. */
const findOwn = (
  quote: Quote,
  lines: readonly string[],
  guess: Guess | undefined,
  starts: readonly number[],
) => {
  const same = findSame(quote, lines, starts);

  if (same) {
    return isReplaced(quote, lines, same.start, guess) ? undefined : same.start;
  }

  const ordered = inOrder(quote, starts);

  if (ordered === undefined || isElsewhere(quote, lines, ordered, guess)) {
    return undefined;
  }

  return isReordered(quote, lines, ordered, starts) ? undefined : ordered;
};

const withoutIndent = (lines: readonly string[]) => lines.map((line) => line.trimStart());

/**
 * Where the quoted code got another indent, or nothing when that is not certain. Give the places
 * where it still has its own indent. When it fits best at one of those, it got no other one.
 */
const findIndented = (
  quote: Quote,
  lines: readonly string[],
  guess: Guess | undefined,
  same: readonly number[],
) => {
  const before = withoutIndent(quote.before).filter(hasWord);
  const code = withoutIndent(quote.code);
  const after = withoutIndent(quote.after).filter(hasWord);
  const bare = { ...quote, before, code, after };
  const bareLines = withoutIndent(lines);
  const starts = startsOf(bareLines, code);

  const countAround = (start: number, end: number) =>
    wordsBefore(bare, bareLines, start, longestGap) + wordsAfter(bare, bareLines, end, longestGap);

  const known = before.length + after.length;
  const isRepeated = quote.copies > 1 || starts.length > 1;
  const share = isRepeated ? known : known / 2;
  const enough = Math.max(1, share);

  const [best, ...others] = starts
    .map((start) => ({ start, words: countAround(start, start + code.length) }))
    .filter(({ words }) => words >= enough);

  if (!best || others.length > 0 || same.includes(best.start)) {
    return undefined;
  }

  // The same code with another indent can be a copy, while the quoted one is changed or gone.
  if (guess && guess.words >= best.words && !isInside(quote, best.start, guess)) {
    return undefined;
  }

  const places = Array.from({ length: lines.length + 1 }, (_, place) => place);
  const isGone = places.some((place) => countAround(place, place) > best.words);

  return isGone ? undefined : best.start;
};

/** Whether a place has more of the code around the quote than any copy of it had at first. */
const fitsBest = (quote: Quote, lines: readonly string[], start: number | undefined) =>
  start !== undefined && wordsAround(quote, lines, start) > quote.rival;

/** Finds a quote in the file as it is now, or the lines that took its place. */
export const findQuote = (quote: Quote, lines: readonly string[]): Found => {
  const { line, code } = quote;
  const starts = startsOf(lines, code);
  const guess = guessPlace(quote, lines);
  const own = findOwn(quote, lines, guess, starts);
  const isSure = fitsBest(quote, lines, own);
  // Another line can read the same now, because it got the indent that the quote had.
  const indented = isSure ? undefined : findIndented(quote, lines, guess, starts);

  if (own !== undefined && indented === undefined) {
    return sameAt(quote, own);
  }

  const within = guess && findWithin(quote, lines, guess, starts);

  if (within) {
    return within;
  }

  if (indented !== undefined) {
    return { range: [indented + 1, indented + code.length], isSame: false };
  }

  const start = guess?.start ?? Math.max(0, Math.min(line, lines.length) - 1);
  const end = guess?.end ?? Math.min(start + code.length, lines.length);
  const above = Math.max(1, start);

  // Without anything in its place, the comment stays at the line above.
  return { range: end > start ? [start + 1, end] : [above, above], isSame: false };
};
