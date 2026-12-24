import type { Characters } from '../review.ts';

/** Some lines, or the part of them that starts in the first line and ends in the last one. */
interface Part {
  readonly code: readonly string[];
  readonly from?: number;
  readonly to?: number;
}

const word = /[\p{L}\p{N}_$]/u;

const isInWord = (text: string, at: number) =>
  word.test(text.charAt(at - 1)) && word.test(text.charAt(at));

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

  for (let at = text.indexOf(wanted); at !== -1; at = text.indexOf(wanted, at + 1)) {
    const isSameStart = isInWord(text, at) === isInWord(whole, start);
    const isSameEnd = isInWord(text, at + wanted.length) === isInWord(whole, end);

    if (isSameStart && isSameEnd) {
      starts.push(at);
    }
  }

  return starts;
};

const placeAt = (text: string, at: number) => {
  const above = text.slice(0, at).split('\n');

  return { line: above.length - 1, offset: lengthOfLast(above) };
};

/** Finds the text of a part in other lines, unless it is or was there more than once. */
export const findText = (
  part: Part,
  lines: readonly string[],
):
  | { readonly first: number; readonly last: number; readonly characters: Characters }
  | undefined => {
  const text = lines.join('\n');
  const [start, ...others] = startsIn(text, part);
  const isOnly = others.length === 0 && startsIn(part.code.join('\n'), part).length === 1;

  if (start === undefined || !isOnly) {
    return undefined;
  }

  const first = placeAt(text, start);
  const last = placeAt(text, start + textOf(part).length);

  return { first: first.line, last: last.line, characters: [first.offset, last.offset] };
};
