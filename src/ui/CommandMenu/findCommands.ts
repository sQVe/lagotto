interface Findable {
  readonly label: string;
  /** Other words for it, with a comma between them. */
  readonly synonyms: string;
  /** Marks as viewed, clears or deletes. Another list puts it first only by its whole name. */
  readonly guarded?: boolean;
  /** Takes away what the reader wrote. It comes first only when a typed word asks for that. */
  readonly deletes?: boolean;
}

/** Keeps a row out of a list while it cannot be used. */
export const whenUsable = <Row extends { readonly disabled: boolean }>(row: Row): readonly Row[] =>
  row.disabled ? [] : [row];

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

/** Longer words that start with these count too, but "deleted" asks for what is gone already. */
const deletingWords = ['del', 'remove', 'clear', 'discard', 'erase', 'wipe', 'empty'];

/** Whether every typed word fits a command, and one of them asks to delete. */
const asksToDelete = (query: string, { label, synonyms }: Findable) => {
  const words = wordsOf(query);
  const vocabulary = wordsOf(label + ' ' + synonyms);

  return (
    words.every((word) => vocabulary.some((other) => word === other || fits(word, other))) &&
    words.some(
      (word) => !word.endsWith('ed') && deletingWords.some((other) => word.startsWith(other)),
    )
  );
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
 * name come first, starting with those whose name begins with them, then those with every word in
 * their name or synonyms. Those with only some of the words are loose.
 */
const rank = <C extends Findable>(query: string, commands: readonly C[]) => {
  const typed = query.toLowerCase().split(/\s+/u).filter(Boolean);

  if (typed.length === 0) {
    return { fitting: commands, loose: [] };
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
    const isLoose = worths.some((worth) => worth > 0);

    if (isNamed(command) || !(isWhole || isLoose)) {
      return [];
    }

    const isSaid = phrases.some(
      (phrase) => phrase.length > 0 && said.includes(' ' + phrase.join(' ') + ' '),
    );

    const total = worths.reduce((sum, worth) => sum + worth, 0);

    return [{ command, isWhole, score: total + (isSaid ? wholePhrase : 0) }];
  });

  const ranked = others.toSorted((one, other) => other.score - one.score);
  const whole = ranked.filter(({ isWhole }) => isWhole).map(({ command }) => command);
  const loose = ranked.filter(({ isWhole }) => !isWhole).map(({ command }) => command);

  return { fitting: [...named, ...whole], loose: named.length === 0 ? loose : [] };
};

/**
 * Shows commands with only some of the words too, when no name has them all. One that deletes goes
 * last unless the words ask for that, and shows only when there is another to run.
 */
export const findCommands = <C extends Findable>(
  query: string,
  commands: readonly C[],
): readonly C[] => {
  const { fitting, loose } = rank(query, commands);
  const found = [...fitting, ...loose];
  const isMeant = (command: C) => command.deletes !== true || asksToDelete(query, command);
  const meant = found.filter(isMeant);

  return meant.length === 0 ? [] : [...meant, ...found.filter((command) => !isMeant(command))];
};

/**
 * Finds a command from an open list. A whole name comes first, whichever list holds it. Otherwise
 * the other lists count only while no command here has every word. One that shares only some of the
 * words stays out, so that Enter does not run what nobody meant. When the likeliest is a guarded
 * command of another list, only the unguarded ones here show: a harmless one from elsewhere, such as
 * undoing what was asked for, is not what was meant either.
 */
export const findInList = <C extends Findable>(
  query: string,
  inside: readonly C[],
  everywhere: readonly C[],
): readonly C[] => {
  const words = wordsOf(query);
  const isWholeName = ({ label }: C) => wordsOf(label).join(' ') === words.join(' ');

  const hasWords = (command: C) => {
    const { vocabulary } = describe(command);
    const name = wordsOf(command.label);

    return words.every(
      (word) => vocabulary.has(word) || name.some((other) => other.startsWith(word)),
    );
  };

  const others = inside.some(hasWords) ? [] : everywhere;
  const searched = new Set([...everywhere.filter(isWholeName), ...inside, ...others]);

  const { fitting: ranked } = rank(query, [...searched]);

  const fitting = ranked.filter(
    (command) => command.deletes !== true || asksToDelete(query, command),
  );

  const [first] = fitting;

  if (first?.guarded !== true || inside.includes(first) || isWholeName(first)) {
    return fitting;
  }

  return fitting.filter((command) => inside.includes(command) && command.guarded !== true);
};

/** Found only by a whole name, because "sh" is more often the start of "show" than of Shift. */
const modifiers = new Map([
  ['Ctrl', ['ctrl', 'control']],
  ['Shift', ['shift']],
  ['⌘', ['⌘', 'cmd', 'command']],
]);

const isKey = (typed: string, key: string) => {
  const name = key === 'Space' ? 'spacebar' : key.toLowerCase();
  const isStart = typed.length > 1 && name.startsWith(typed);

  return modifiers.get(key)?.includes(typed) ?? (typed === name || isStart);
};

/** Needs a key as many times as it is typed, so that "z z" is not Ctrl+Z. */
const hasKeys = (typed: readonly string[], keys: readonly string[]) =>
  typed.every(
    (word) =>
      keys.filter((key) => isKey(word, key)).length >=
      typed.filter((other) => other === word).length,
  );

/**
 * Finds a hotkey by its keys, such as "space" or "ctrl+k", or by what it does. Those with the typed
 * keys come first, starting with those that need the fewest.
 */
export const findHotkeys = <C extends Findable & { readonly keys?: readonly string[] | undefined }>(
  query: string,
  hotkeys: readonly C[],
): readonly C[] => {
  const typed = query
    .toLowerCase()
    .split(/[\s+-]+/u)
    .filter(Boolean);

  if (typed.length === 0) {
    return hotkeys;
  }

  const pressed = hotkeys
    .filter(({ keys = [] }) => hasKeys(typed, keys))
    .toSorted((one, other) => (one.keys?.length ?? 0) - (other.keys?.length ?? 0));

  return [...new Set([...pressed, ...rank(query, hotkeys).fitting])];
};
