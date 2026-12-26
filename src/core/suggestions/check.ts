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

const isNamed = (path: string, name: string) => {
  // A bracket can start a folder name or the remark that the name is in.
  const names = [name, name.replace(/^[[(]+/u, '')];
  const fromRoot = names.map((one) => one.replace(/^(?:[.~@]{0,2}\/)+/u, ''));

  return fromRoot.some((one) => ('/' + path).endsWith('/' + one));
};

/** The words of a reason that can be a file name. */
const namesIn = (reason: string) => reason.match(/[\p{L}\p{N}_@~+$()[\]/.-]*\.\p{L}\w*/gu) ?? [];

/** Whether a reason names a file of the repository other than the quoted ones. */
export const namesOthers = (
  reason: string,
  { quoted, all }: { readonly quoted: readonly string[]; readonly all: readonly string[] },
): boolean =>
  namesIn(reason)
    .filter((name) => !quoted.some((path) => isNamed(path, name)))
    .some((name) => all.some((path) => isNamed(path, name)));

/** A reason as it is shown. Line numbers after a file name go, because the agent can get them wrong. */
export const reasonText = (reason: string): string => {
  const unnumbered = reason.replaceAll(/(\.\p{L}\w*):\d+(?:[-–]\d+)?/gu, '$1');
  const line = unnumbered.replaceAll(/\s+/gu, ' ').trim();

  return plainText(line, reasonLimit);
};
