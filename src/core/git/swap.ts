/** The words that differ between a line and the one that replaced it. */
export interface Swap {
  readonly from: string;
  readonly to: string;
  /** Where the new words start in the new line. */
  readonly start: number;
  /** The old line, and where the old words start in it. */
  readonly old: string;
  readonly oldStart: number;
  /** Whether a word stayed. Otherwise they can be two lines that have nothing to do with each other. */
  readonly keepsWords: boolean;
}

const parts = /\s+|[\p{L}\p{N}_$]+|./gsu;
const word = /[\p{L}\p{N}_$]/u;

/** Generated code can have lines so long that comparing them takes too much time. */
const longest = 2000;

const split = (line: string): readonly string[] => line.trim().match(parts) ?? [];

const leadingSpace = (text: string) => text.length - text.trimStart().length;

const sizeOf = (cut: readonly string[]) => cut.join('').length;

/** Cuts off what both lines start and end with. Finds nothing when no word was replaced. */
export const swapOf = (old: string, now: string): Swap | undefined => {
  if (Math.max(old.length, now.length) > longest) {
    return undefined;
  }

  const before = split(old);
  const after = split(now);
  const shortest = Math.min(before.length, after.length);
  let first = 0;
  let last = 0;

  while (first < shortest && before[first] === after[first]) {
    first++;
  }

  while (last < shortest - first && before.at(-1 - last) === after.at(-1 - last)) {
    last++;
  }

  const from = before
    .slice(first, before.length - last)
    .join('')
    .trim();

  const added = after.slice(first, after.length - last).join('');
  const removed = before.slice(first, before.length - last).join('');
  const lead = sizeOf(before.slice(0, first));

  const kept = [...before.slice(0, first), ...before.slice(before.length - last)].join('');

  /** Where the first word of a cut starts in its line. */
  const startIn = (line: string, part: string) => leadingSpace(line) + lead + leadingSpace(part);

  return word.test(from)
    ? {
        from,
        to: added.trim(),
        start: startIn(now, added),
        old,
        oldStart: startIn(old, removed),
        keepsWords: word.test(kept),
      }
    : undefined;
};

/** Quotes and brackets are only in a swap when they changed too, so they do not count. */
export const wordsOf = (text: string): string =>
  text.replaceAll(/^[^\p{L}\p{N}_$]+|[^\p{L}\p{N}_$]+$/gu, '');

/** Where whole words are in a text. */
const placesIn = (text: string, wanted: string): readonly number[] => {
  const places: number[] = [];

  for (let at = text.indexOf(wanted); at !== -1; at = text.indexOf(wanted, at + 1)) {
    const isStart = !word.test(text.charAt(at - 1));
    const isEnd = !word.test(text.charAt(at + wanted.length));

    if (isStart && isEnd) {
      places.push(at);
    }
  }

  return places;
};

/** Whether a swap changed these words, or some of them, and did not only move them. */
export const changesWords = (
  { from, to, old, oldStart, keepsWords }: Swap,
  words: string,
): boolean =>
  keepsWords &&
  placesIn(to, words).length === 0 &&
  placesIn(old, words).some((at) => at < oldStart + from.length && at + words.length > oldStart);
