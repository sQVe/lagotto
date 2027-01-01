import { Buffer } from 'node:buffer';

/** Lines that stand elsewhere in the new version: the first old and new one, and how many. */
export type Move = [old: number, next: number, lines: number];

interface Line {
  readonly number: number;
  text: string;
}

/** Finds the lines of one file that moved. */
export interface MoveFinder {
  /** Starts a hunk at its first old and new line. */
  readonly hunk: (old: number, next: number) => void;
  /** Takes the next line of the patch, with its marker and without its line end. */
  readonly line: (marker: string, data: Buffer) => void;
  /** Says that the last line has no line end, which makes it another line. */
  readonly note: () => void;
  readonly finish: () => readonly Move[];
}

/** Shorter blocks are often the same by chance, such as two common lines of a style rule. */
const leastLines = 3;
const leastCharacters = 40;

/** The most to hold on to, in bytes, so that a huge file does not fill the memory. */
const mostBytes = 8_000_000;

/** About what a line takes besides its text. */
const lineBytes = 64;

const wordCharacters = /[\p{L}\p{N}]/gu;

/** Reads the text as UTF-8 first, because it has a character for each byte. */
const countWords = ({ text }: Line) =>
  Buffer.from(text, 'latin1').toString('utf8').match(wordCharacters)?.length ?? 0;

const isMoveOf = (lines: readonly Line[]) => {
  const counts = lines.map(countWords).filter((count) => count > 0);
  const characters = counts.reduce((total, count) => total + count, 0);

  return counts.length >= leastLines && characters >= leastCharacters;
};

/** The place of each text that is there once. */
const uniqueIn = (lines: readonly Line[]) => {
  const places = new Map<string, number | undefined>();

  for (const [place, line] of lines.entries()) {
    const only = places.has(line.text) ? undefined : place;

    places.set(line.text, only);
  }

  return places;
};

/** The line above or below another one in the file, if it changed too. */
const besideIn = (lines: readonly Line[], place: number, step: 1 | -1) => {
  const number = lines[place]?.number ?? 0;
  const beside = lines[place + step];

  return beside?.number === number + step ? beside : undefined;
};

/**
 * Finds blocks of removed lines that were added elsewhere without any change. Each starts from a line
 * that is there once on both sides, because a block of common lines could belong to several others.
 */
const movesIn = (removed: readonly Line[], added: readonly Line[]): readonly Move[] => {
  const olds = uniqueIn(removed);
  const news = uniqueIn(added);
  const takenOld = new Set<number>();
  const takenNew = new Set<number>();
  const moves: Move[] = [];

  /** Whether the lines beside two others are the same too, and in no other move. */
  const goesOn = (old: number, next: number, step: 1 | -1) => {
    const line = besideIn(removed, old, step);
    const match = besideIn(added, next, step);
    const isTaken = takenOld.has(old + step) || takenNew.has(next + step);

    return line !== undefined && !isTaken && line.text === match?.text;
  };

  /** How many lines in a row are the same from two places on, in one direction. */
  const reach = (old: number, next: number, step: 1 | -1) => {
    let count = 0;

    while (goesOn(old + step * count, next + step * count, step)) {
      count++;
    }

    return count;
  };

  /** The place of the new line that an old one moved to, when there is no doubt. */
  const matchOf = (old: number, line: Line) => {
    const next = news.get(line.text);
    const isOnce = olds.get(line.text) === old && countWords(line) > 0;

    return isOnce && next !== undefined && !takenNew.has(next) ? next : undefined;
  };

  for (const [old, line] of removed.entries()) {
    const next = takenOld.has(old) ? undefined : matchOf(old, line);

    if (next === undefined) {
      continue;
    }

    const above = reach(old, next, -1);
    const count = above + 1 + reach(old, next, 1);
    const block = removed.slice(old - above, old - above + count);
    const [first] = block;
    const start = added[next - above];

    if (first && start && isMoveOf(block)) {
      moves.push([first.number, start.number, count]);

      for (let place = 0; place < count; place++) {
        takenOld.add(old - above + place);
        takenNew.add(next - above + place);
      }
    }
  }

  return moves;
};

export const moveFinder = (): MoveFinder => {
  const removed: Line[] = [];
  const added: Line[] = [];
  let left = 0;
  let right = 0;
  let bytes = 0;
  let last: Line | undefined;

  return {
    hunk(old, next): void {
      left = old;
      right = next;
    },
    line(marker, data): void {
      last = undefined;

      if (marker !== ' ') {
        bytes += data.length + lineBytes;

        if (bytes <= mostBytes) {
          const [lines, number] = marker === '-' ? [removed, left] : [added, right];

          last = { number, text: data.toString('latin1') };
          lines.push(last);
        }
      }

      left += marker === '+' ? 0 : 1;
      right += marker === '-' ? 0 : 1;
    },
    note(): void {
      if (last) {
        last.text += '\n';
      }
    },
    finish: () => (bytes > mostBytes ? [] : movesIn(removed, added)),
  };
};
