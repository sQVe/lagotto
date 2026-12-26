import { plainText } from '../plainText.ts';
import type { Claim } from './question.ts';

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

const extensionOf = (path: string) => /\.[^./]+$/u.exec(path)?.[0];

/**
 * Whether a reason names a file that it does not quote. The files of the review tell a file name from
 * code such as `review.files`.
 */
export const namesOthers = (
  { reason, path, elsewhere }: Claim,
  paths: readonly string[],
): boolean => {
  const extensions = new Set([...paths, elsewhere?.path ?? ''].map(extensionOf));
  const quoted = new Set([path, elsewhere?.path ?? path].map(nameOf));
  const names = reason.match(/[\w@/.-]*\w\.\w+/gu) ?? [];

  return names.some((name) => extensions.has(extensionOf(name)) && !quoted.has(nameOf(name)));
};

/** A reason as it is shown. Line numbers go, because the agent can get them wrong. */
export const reasonText = (reason: string): string => {
  const unnumbered = reason.replaceAll(/(\.\w+):\d+(?:[-–]\d+)?/gu, '$1');
  const line = unnumbered.replaceAll(/\s+/gu, ' ').trim();

  return plainText(line, reasonLimit);
};
