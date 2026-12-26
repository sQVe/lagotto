import { plainText } from '../plainText.ts';

const reasonLimit = 200;

/** A shorter part of a line, such as a brace or a common word, says too little about it. */
const shortestPart = 12;

const word = /\p{L}{2}/u;

const holdsQuote = (line: string, quote: string) => {
  const isPart = quote.length >= shortestPart && line.includes(quote);

  return isPart || line.trim() === quote;
};

/** Whether a quote is in one of these lines. */
export const isQuoted = (lines: readonly string[], text: string): boolean => {
  const quote = text.trim();

  return word.test(quote) && lines.some((line) => holdsQuote(line, quote));
};

/** The number of the line with a quote, and the nearest one when several have it. */
export const lineWith = (
  lines: readonly string[],
  { text, line: named }: { readonly text: string; readonly line: number },
): number | undefined => {
  const quote = text.trim();
  const found = lines.flatMap((line, index) => (holdsQuote(line, quote) ? [index + 1] : []));
  const distance = (line: number) => Math.abs(line - named);

  return word.test(quote)
    ? found.toSorted((one, other) => distance(one) - distance(other))[0]
    : undefined;
};

const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** The places in a reason where a file name ends, when it is not a part of a longer name. */
const endsOf = (reason: string, name: string) => {
  const ends: number[] = [];

  if (!name.includes('.')) {
    return ends;
  }

  for (let start = reason.indexOf(name); start !== -1; start = reason.indexOf(name, start + 1)) {
    const end = start + name.length;
    const goesOn = /^\.?[\p{L}\p{N}_]/u.test(reason.slice(end));

    if (!goesOn && !/[\p{L}\p{N}_.-]$/u.test(reason.slice(0, start))) {
      ends.push(end);
    }
  }

  return ends;
};

/** How much of a path a text ends with. A whole folder name counts for more than a part of one. */
const sharedEnd = (text: string, path: string) => {
  const rooted = '/' + path;
  let length = 0;

  while (length < rooted.length && text.at(-1 - length) === rooted.at(-1 - length)) {
    length += 1;
  }

  if (length < nameOf(path).length) {
    return 0;
  }

  return rooted.at(-1 - length) === '/' ? length + 1 : length;
};

/** Whether a reason names a file of the repository other than the quoted ones. */
export const namesOthers = (
  reason: string,
  { quoted, all }: { readonly quoted: readonly string[]; readonly all: readonly string[] },
): boolean =>
  all.some((path) =>
    endsOf(reason, nameOf(path)).some((end) => {
      const text = reason.slice(0, end);

      // Files can share a name, so the words before it decide which one is meant.
      return quoted.every((one) => sharedEnd(text, one) < sharedEnd(text, path));
    }),
  );

/** A reason as it is shown. Line numbers after a file name go, because the agent can get them wrong. */
export const reasonText = (reason: string): string => {
  const unnumbered = reason.replaceAll(/(\.\p{L}\w*):\d+(?:[-–]\d+)?/gu, '$1');
  const line = unnumbered.replaceAll(/\s+/gu, ' ').trim();

  return plainText(line, reasonLimit);
};
