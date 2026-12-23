/** A name by its letters, so that an emoji is one of them. */
export type Letters = ArrayLike<string>;

type Fits = (letter: string) => boolean;

/** What a name has to hold at one place: any letters, a letter that fits, or this letter. */
type Place = 'any' | Fits | { readonly letter: string };

type Token = Place | 'folders' | 'slash';

/** What a pattern has between two slashes: any folders, or one name. */
type Part = 'folders' | readonly Place[];

interface Read<A> {
  readonly value: A;
  /** The place after what was read. */
  readonly end: number;
}

export interface Glob {
  /** Brings back what the patterns before it hid. */
  readonly negated: boolean;
  readonly onlyFolders: boolean;
  /** Tells for each folder on the way to a path, and then for the path itself, whether it matches. */
  readonly matches: (parts: readonly Letters[]) => readonly boolean[];
}

/** The named sets, each as pairs of a first and a last letter. */
const namedSets = new Map([
  ['alnum', '09AZaz'],
  ['alpha', 'AZaz'],
  ['blank', '\t\t  '],
  ['cntrl', '\u0000\u001F\u007F\u007F'],
  ['digit', '09'],
  ['graph', '!~'],
  ['lower', 'az'],
  ['print', ' ~'],
  ['punct', '!/:@[`{~'],
  ['space', '\t\r  '],
  ['upper', 'AZ'],
  ['xdigit', '09AFaf'],
]);

/** Reads one letter of a set, which a backslash can come before. */
const readLetter = (text: string, start: number): Read<string> => {
  const isEscaped = text[start] === '\\';
  const at = isEscaped ? start + 1 : start;

  const [value = ''] = text.slice(at, at + 2);

  return { value, end: at + Math.max(1, value.length) };
};

/** Reads one part of a set: a named one, a range or a letter. */
const readRanges = (text: string, start: number): Read<readonly string[]> | undefined => {
  const [whole = '', name = ''] = /^\[:([^\]]*):\]/u.exec(text.slice(start)) ?? [];

  if (whole !== '') {
    const pairs = namedSets.get(name)?.match(/../gsu);

    return pairs ? { value: pairs, end: start + whole.length } : undefined;
  }

  const from = readLetter(text, start);
  const isRange = text[from.end] === '-' && text[from.end + 1] !== ']';
  const to = isRange ? readLetter(text, from.end + 1) : from;

  if (from.value === '' || to.value === '') {
    return undefined;
  }

  // Git also takes the first letter of a range that runs backwards.
  return { value: [from.value + from.value, from.value + to.value], end: to.end };
};

const escapeLetter = (letter: string) => letter.replaceAll(/[\\\]^-]/gu, String.raw`\$&`);

/** One lookup for a letter, however many ranges there are. */
const holdsLetter = (ranges: readonly string[]): Fits => {
  const written = ranges
    .filter(([low = '', high = '']) => (low.codePointAt(0) ?? 0) <= (high.codePointAt(0) ?? 0))
    .map(([low = '', high = '']) => escapeLetter(low) + '-' + escapeLetter(high));

  const letters = new RegExp('[' + written.join('') + ']', 'u');

  return (letter) => letters.test(letter);
};

/** Reads a set such as `[a-z]`. Git matches nothing with one that is never closed. */
const readSet = (text: string, start: number): Read<Fits> | undefined => {
  const [opening = ''] = /^\[[!^]?/u.exec(text.slice(start)) ?? [];
  const isNegated = opening.length > 1;
  const first = start + opening.length;
  const ranges: string[] = [];
  let at = first;

  // A bracket at the start is one of the letters.
  while (at === first || text[at] !== ']') {
    const read = readRanges(text, at);

    if (!read) {
      return undefined;
    }

    ranges.push(...read.value);
    at = read.end;
  }

  const isIn = holdsLetter(ranges);

  return { value: (letter) => isIn(letter) !== isNegated, end: at + 1 };
};

const readToken = (text: string, at: number): Read<Token> | undefined => {
  const letter = text[at];

  if (letter === '/') {
    return { value: 'slash', end: at + 1 };
  }

  if (letter === '?') {
    return { value: () => true, end: at + 1 };
  }

  if (letter === '[') {
    return readSet(text, at);
  }

  if (letter === '*') {
    const [stars = ''] = /^\*+/u.exec(text.slice(at)) ?? [];
    const end = at + stars.length;
    const isAlone = /(?:^|\/)$/u.test(text.slice(0, at)) && /^(?:$|\/)/u.test(text.slice(end));

    return { value: isAlone && stars.length > 1 ? 'folders' : 'any', end };
  }

  const { value, end } = readLetter(text, at);

  if (value === '') {
    return undefined;
  }

  return { value: value === '/' ? 'slash' : { letter: value }, end };
};

/** The pattern between its slashes. A broken pattern gives nothing, and matches nothing. */
const readParts = (text: string): readonly Part[] | undefined => {
  const parts: Part[] = [];
  let part: Place[] = [];
  let at = 0;

  while (at < text.length) {
    const read = readToken(text, at);

    if (!read) {
      return undefined;
    }

    at = read.end;

    if (read.value === 'folders') {
      parts.push('folders');
      // At the end, two stars are what is in the folder, and not the folder itself.
      part = at === text.length ? ['any'] : [];
      // The slash that follows belongs to them.
      at += 1;
    } else if (read.value === 'slash') {
      parts.push(part);
      part = [];
    } else {
      part.push(read.value);
    }
  }

  return [...parts, part];
};

const fits = (wanted: Place | undefined, letter: string) => {
  if (wanted === undefined || wanted === 'any') {
    return false;
  }

  return typeof wanted === 'function' ? wanted(letter) : wanted.letter === letter;
};

/**
 * Matches one name. Only the last star passed can be tried again, because what an earlier one would
 * reach, the last one reaches too. So the work never grows faster than the two lengths multiplied.
 */
const matchName = (part: readonly Place[], name: Letters) => {
  let at = 0;
  let star = -1;
  let tried = 0;
  let letter = 0;

  while (letter < name.length) {
    if (part[at] === 'any') {
      star = at;
      tried = letter;
      at += 1;
    } else if (fits(part[at], name[letter] ?? '')) {
      at += 1;
      letter += 1;
    } else if (star === -1) {
      return false;
    } else {
      tried += 1;
      letter = tried;
      at = star + 1;
    }
  }

  return part.slice(at).every((wanted) => wanted === 'any');
};

/** Follows every way through the pattern at once, so none is tried twice. */
const matchParts = (parts: readonly Part[]) => {
  // Two stars can stand for no folder at all, so what follows them can be next too.
  const pass = (places: readonly number[]) => {
    const open = new Set(places);

    for (const place of open) {
      if (parts[place] === 'folders') {
        open.add(place + 1);
      }
    }

    return open;
  };

  const start = pass([0]);

  return (names: readonly Letters[]) => {
    let open = start;

    return names.map((name) => {
      const next: number[] = [];

      for (const place of open) {
        const part = parts[place];

        if (part === 'folders') {
          next.push(place);
        } else if (part && matchName(part, name)) {
          next.push(place + 1);
        }
      }

      open = pass(next);

      return open.has(parts.length);
    });
  };
};

/** Reads one pattern by the rules of .gitignore. A comment or a broken pattern gives nothing. */
export const readGlob = (pattern: string): Glob | undefined => {
  if (pattern.startsWith('#')) {
    return undefined;
  }

  const negated = pattern.startsWith('!');
  const written = negated ? pattern.slice(1) : pattern;
  const onlyFolders = written.endsWith('/');
  const path = onlyFolders ? written.slice(0, -1) : written;
  const parts = readParts(path.replace(/^\//u, ''));

  if (path === '' || !parts) {
    return undefined;
  }

  // Without a slash, a name matches in any folder.
  const placed = path.includes('/') ? parts : (['folders', ...parts] as const);

  return { negated, onlyFolders, matches: matchParts(placed) };
};
