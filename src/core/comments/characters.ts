import type { Characters } from '../review.ts';

/** Some lines, or the part of them that starts in the first line and ends in the last one. */
interface Part {
  readonly code: readonly string[];
  readonly from?: number;
  readonly to?: number;
}

/** Where some text is in lines. */
interface Place {
  readonly first: number;
  readonly last: number;
  readonly characters: Characters;
}

const word = /[\p{L}\p{M}\p{N}_$]/u;
/** A minus sign, and not a subtraction like `x-30`. */
const signBefore = /(?:^|[^\p{L}\p{N}_$)\]])-$/u;
/** A decimal point, and not a range like `1..30`. */
const pointBefore = /(?:^|[^.])\.$/u;
const digit = /^\d/u;
const decimalsAfter = /^\.\d/u;

const isInNumber = (text: string, at: number) => {
  const before = text.slice(Math.max(0, at - 2), at);
  const isStarted = signBefore.test(before) || pointBefore.test(before);
  const goesOn = /\d$/u.test(before) && decimalsAfter.test(text.slice(at, at + 2));

  const starts = isStarted && digit.test(text.charAt(at));

  return starts || goesOn;
};

const isInWord = (text: string, at: number) => {
  const isBetween = word.test(text.charAt(at - 1)) && word.test(text.charAt(at));

  return isBetween || isInNumber(text, at);
};

const lengthOfLast = (code: readonly string[]) => code.at(-1)?.length ?? 0;

/** The characters of a part, or nothing when it is whole lines. */
export const charactersOf = ({ code, from, to }: Part): Characters | undefined =>
  from === undefined && to === undefined ? undefined : [from ?? 0, to ?? lengthOfLast(code)];

const boundsOf = (part: Part) => {
  const whole = part.code.join('\n');
  const last = lengthOfLast(part.code);

  return { whole, start: part.from ?? 0, end: whole.length - last + (part.to ?? last) };
};

export const textOf = (part: Part): string => {
  const { whole, start, end } = boundsOf(part);

  return whole.slice(start, end);
};

/** Where the text of a part is, unless it now starts or ends inside a longer word. */
const startsIn = (text: string, part: Part) => {
  const { whole, start, end } = boundsOf(part);
  const wanted = whole.slice(start, end);
  const starts: number[] = [];

  if (wanted === '') {
    return starts;
  }

  for (let at = text.indexOf(wanted); at !== -1; at = text.indexOf(wanted, at + 1)) {
    const isSameStart = isInWord(text, at) === isInWord(whole, start);
    const isSameEnd = isInWord(text, at + wanted.length) === isInWord(whole, end);

    if (isSameStart && isSameEnd) {
      starts.push(at);
    }
  }

  return starts;
};

/** Finds the line of places in a text. Give them from the top down. */
const linesFor = (lines: readonly string[]) => {
  let line = 0;
  let above = 0;

  return (at: number) => {
    let length = lines[line]?.length ?? Infinity;

    while (above + length < at) {
      above += length + 1;
      line++;
      length = lines[line]?.length ?? Infinity;
    }

    return { line, offset: at - above };
  };
};

/** Every place in some lines that has the text of a part. */
export const placesOf = (part: Part, lines: readonly string[]): readonly Place[] => {
  const { length } = textOf(part);
  const startAt = linesFor(lines);
  const endAt = linesFor(lines);

  return startsIn(lines.join('\n'), part).map((start) => {
    const first = startAt(start);
    const last = endAt(start + length);

    return { first: first.line, last: last.line, characters: [first.offset, last.offset] };
  });
};

/** Finds the text of a part in other lines, unless it is or was there more than once. */
export const findText = (part: Part, lines: readonly string[]): Place | undefined => {
  const [place, ...others] = placesOf(part, lines);
  const isOnly = others.length === 0 && placesOf(part, part.code).length === 1;

  return isOnly ? place : undefined;
};
