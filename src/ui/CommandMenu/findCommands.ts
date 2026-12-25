interface Findable {
  readonly label: string;
  /** Other words for it, with a comma between them. */
  readonly synonyms: string;
}

const small = new Set(
  'a an and as at be by can do for how i in is it let my of on or the this to too with'.split(' '),
);

const wordsOf = (text: string) =>
  (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => !small.has(word));

/** Shorter words are too often one letter away from another word. */
const shortestWithTypo = 5;

const hasOneTypo = (typed: string, word: string) => {
  if (Math.max(typed.length, word.length) < shortestWithTypo) {
    return false;
  }

  let same = 0;

  while (same < typed.length && typed[same] === word[same]) {
    same++;
  }

  const rest = typed.slice(same);
  const wanted = word.slice(same);

  const isWrong = rest.slice(1) === wanted.slice(1);
  const isExtra = rest.slice(1) === wanted;
  const isMissing = rest === wanted.slice(1);

  return isWrong || isExtra || isMissing;
};

/** How many letters an ending such as "ing" can add to a word. */
const longestEnding = 3;

const fits = (typed: string, word: string) => {
  const isStart = typed.length > 1 && word.startsWith(typed);
  const isShortEnding = typed.length - word.length <= longestEnding;
  const isEnded = word.length > 2 && typed.startsWith(word) && isShortEnding;

  return isStart || isEnded || hasOneTypo(typed, word);
};

/** What it counts for that a whole name or synonym was typed. */
const wholePhrase = 2;

const describe = <C extends Findable>(command: C) => {
  const phrases = [command.label, ...command.synonyms.split(',')].map(wordsOf);

  return { command, phrases, vocabulary: new Set(phrases.flat()) };
};

type Known = ReturnType<typeof describe>;

/** What a word that only fits is worth beside the same word typed in full. */
const partly = 0.7;

/**
 * Tells what a typed word is worth for a command. The more commands it fits, the less it says, so
 * that "change" does not count as much as the rare "changelog" that starts with it.
 */
const weigh = (word: string, known: readonly Known[]) => {
  const fitted = known.map(({ vocabulary }) => {
    const isWhole = vocabulary.has(word);

    if (isWhole) {
      return 1;
    }

    return [...vocabulary].some((other) => fits(word, other)) ? partly : 0;
  });

  const uses = fitted.filter((fit) => fit > 0).length;

  return fitted.map((fit) => (fit === 0 ? 0 : fit * Math.log(1 + known.length / uses)));
};

/**
 * The commands that the typed words can mean, the likeliest first. Those with every word in their
 * name come first, starting with those whose name begins with them, then those with every word in their name or synonyms. Those with only some of the
 * words show when no name has them all.
 */
export const findCommands = <C extends Findable>(
  query: string,
  commands: readonly C[],
): readonly C[] => {
  const typed = query.toLowerCase().split(/\s+/u).filter(Boolean);

  if (typed.length === 0) {
    return commands;
  }

  const isNamed = ({ label }: C) => typed.every((word) => label.toLowerCase().includes(word));
  const opening = typed.join(' ');
  const isOpened = ({ label }: C) => label.toLowerCase().startsWith(opening);

  const named = commands
    .filter(isNamed)
    .toSorted((one, other) => Number(isOpened(other)) - Number(isOpened(one)));

  const words = wordsOf(query);
  const said = ' ' + words.join(' ') + ' ';
  const known = commands.map(describe);
  const weighed = words.map((word) => weigh(word, known));

  const others = known.flatMap(({ command, phrases }, index) => {
    const worths = weighed.map((worth) => worth[index] ?? 0);

    const isWhole = words.length > 0 && worths.every((worth) => worth > 0);
    const isLoose = named.length === 0 && worths.some((worth) => worth > 0);

    if (isNamed(command) || !(isWhole || isLoose)) {
      return [];
    }

    const isSaid = phrases.some(
      (phrase) => phrase.length > 0 && said.includes(' ' + phrase.join(' ') + ' '),
    );

    const total = worths.reduce((sum, worth) => sum + worth, 0);

    return [{ command, isWhole, score: total + (isSaid ? wholePhrase : 0) }];
  });

  const ranked = others.toSorted(
    (one, other) => Number(other.isWhole) - Number(one.isWhole) || other.score - one.score,
  );

  return [...named, ...ranked.map(({ command }) => command)];
};
