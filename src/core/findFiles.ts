interface Listed {
  readonly path: string;
  readonly from?: string;
}

interface Match {
  readonly score: number;
  /** The positions of the letters that matched, counted in whole characters. */
  readonly marks: readonly number[];
}

/** One way to match the letters typed so far, up to the one at `index`. */
interface Step {
  readonly score: number;
  readonly index: number;
  readonly before: Step | undefined;
}

type Steps = readonly (Step | undefined)[];

// Whole numbers, so that equal matches get equal scores in whatever order they add up.
const worth = {
  letter: 50,
  inName: 150,
  startOfName: 200,
  startOfWord: 250,
  nextToLast: 300,
  /** Puts a whole name before a longer one that starts with it. */
  endOfName: 100,
};

/** Taken off for each letter skipped between two that match. */
const skipped = 10;

/** Taken off for each letter of the path, so that the shorter of two equal matches comes first. */
const length = 1;

// Lowercase can be longer than the letter it comes from, so change each on its own. By way of the
// capital, σ and ς become the same. The capital ẞ has to become ß first for that.
const lower = (letters: readonly string[]) =>
  letters.map((letter) => letter.toLowerCase().toUpperCase().toLowerCase());

const separators = '/._- ';

const rate = (path: readonly string[], letters: readonly string[]) => {
  const name = path.lastIndexOf('/') + 1;

  return letters.map((letter, index) => {
    const last = path[index - 1] ?? '/';
    const written = path[index];
    const isCapital = written !== letter && written === written?.toUpperCase();
    const isHump = isCapital && last === letters[index - 1];

    return (
      worth.letter +
      (index >= name ? worth.inName : 0) +
      (index === name ? worth.startOfName : 0) +
      (index === letters.length - 1 ? worth.endOfName : 0) +
      (isHump || separators.includes(last) ? worth.startOfWord : 0)
    );
  });
};

/** Whether the letters are there in this order, which is much faster than to find the best ones. */
const hasLetters = (letters: readonly string[], word: readonly string[]) => {
  let found = 0;

  for (const letter of letters) {
    if (letter === word[found]) {
      found++;
    }
  }

  return found === word.length;
};

/** The best way to go on from the last letter typed to the next one, at each place it can be. */
const follow = (
  steps: Steps,
  letter: string,
  letters: readonly string[],
  ratings: readonly number[],
): Steps => {
  const next: (Step | undefined)[] = [];
  let nearest: Step | undefined;
  let nearestScore = -Infinity;

  for (let index = 1; index < letters.length; index++) {
    const last = steps[index - 1];
    const lastScore = last?.score ?? -Infinity;
    const runScore = lastScore + worth.nextToLast;
    const before = runScore >= nearestScore ? last : nearest;

    if (letters[index] === letter && before) {
      const score = Math.max(runScore, nearestScore) + (ratings[index] ?? 0);

      next[index] = { score, index, before };
    }

    if (lastScore > nearestScore) {
      nearest = last;
      nearestScore = lastScore;
    }

    nearestScore -= skipped;
  }

  return next;
};

const matchWord = (
  letters: readonly string[],
  ratings: readonly number[],
  [first, ...rest]: readonly string[],
): Step | undefined => {
  let steps: Steps = letters.map((letter, index) =>
    letter === first ? { score: ratings[index] ?? 0, index, before: undefined } : undefined,
  );

  for (const letter of rest) {
    steps = follow(steps, letter, letters, ratings);
  }

  let best: Step | undefined;

  for (const step of steps) {
    if (step && step.score > (best?.score ?? -Infinity)) {
      best = step;
    }
  }

  return best;
};

const match = (text: string, words: readonly (readonly string[])[]): Match | undefined => {
  // Whole characters, because one outside the basic range takes two places in a string.
  const path = Array.from(text);
  const letters = lower(path);

  if (!words.every((word) => hasLetters(letters, word))) {
    return undefined;
  }

  const ratings = rate(path, letters);
  const marks = new Set<number>();
  let score = -path.length * length;

  for (const word of words) {
    let step = matchWord(letters, ratings, word);

    score += step?.score ?? 0;

    while (step) {
      marks.add(step.index);
      step = step.before;
    }
  }

  return { score, marks: Array.from(marks) };
};

/**
 * The files whose path has the typed letters in this order, the best match first. The letters need
 * not be side by side. A space starts a new word, and words match in any order. A renamed file also
 * matches by its old path. When that is the better match, there is nothing to mark.
 */
export const findFiles = (
  files: readonly Listed[],
  order: readonly number[],
  query: string,
): readonly { readonly index: number; readonly marks: readonly number[] }[] => {
  const words = query
    .split(/\s+/u)
    .filter(Boolean)
    .map((word) => lower(Array.from(word)));

  const found = order.flatMap((index) => {
    const { path = '', from } = files[index] ?? {};
    const now = match(path, words);
    const old = from === undefined ? undefined : match(from, words);

    if (old && old.score > (now?.score ?? -Infinity)) {
      return [{ index, score: old.score, marks: [] }];
    }

    return now ? [{ index, ...now }] : [];
  });

  return found.toSorted((one, other) => other.score - one.score);
};
