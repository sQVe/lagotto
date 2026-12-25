import type { MarkdownIt, StateInline, Token } from 'markdown-it';

/** A place between two characters of the source. Both numbers start at 0. */
export interface Spot {
  readonly line: number;
  readonly column: number;
}

/**
 * Where the next characters of a rendered text were written. Each one is a character of its own in
 * the source when both are as long, and otherwise they stand for all of it, such as `&amp;`.
 */
export interface Origin {
  readonly size: number;
  readonly from: Spot;
  readonly to: Spot;
}

/** The same within the text that the inline parser reads. */
interface Piece {
  readonly size: number;
  readonly at: number;
  readonly end: number;
}

/** What the inline parser had read each time it went on. */
interface Visit {
  readonly at: number;
  readonly count: number;
  readonly isPending: boolean;
}

/** The text that the reader sees for a token. */
export const shownText = ({ type, content }: Token): string => {
  if (type === 'softbreak') {
    return ' ';
  }

  if (type === 'hardbreak') {
    return '\n';
  }

  return type === 'image' ? '[Image: ' + content + ']' : content;
};

const within = (src: string, token: Token, at: number, next: number) => {
  const { type, content, markup } = token;

  if (type === 'softbreak' || type === 'hardbreak') {
    return { at, end: at };
  }

  if (type === 'text_special') {
    return { at, end: at + markup.length };
  }

  if (type === 'code_inline') {
    const inside = at + markup.length;
    const text = src.slice(inside, inside + content.length).replaceAll('\n', ' ');
    // A space beside each of the marks is not shown.
    const start = text === content ? inside : inside + 1;

    return { at: start, end: start + content.length };
  }

  const isSame = type === 'text' && src.startsWith(content, at);

  return { at, end: isSame ? at + content.length : next };
};

type Place = ReturnType<typeof within>;

/** Finds where the tokens were written that one rule made, one after the other. */
const placeInTurn = (src: string, tokens: readonly Token[], start: number, next: number) => {
  let at = start;

  return tokens.map((token): readonly [Token, Place] => {
    const place = within(src, token, at, next);

    if (token.markup === 'autolink') {
      at++;
    } else if (token.type === 'text') {
      at = place.end;
    }

    return [token, place];
  });
};

/** Finds where each token was written, before the parser joins them. */
const placeTokens = ({ src, tokens }: StateInline, visits: readonly Visit[]) => {
  /** Where the plain text began that becomes a token once something else follows. */
  let textAt = 0;

  const places = visits.flatMap(({ at, count, isPending }, index) => {
    const following = visits[index + 1];
    const next = following?.at ?? src.length;
    const pushed = tokens.slice(count, following?.count);
    const plain = isPending && pushed[0]?.type === 'text' ? 1 : 0;

    textAt = isPending ? textAt : at;

    return [
      ...placeInTurn(src, pushed.slice(0, plain), textAt, next),
      ...placeInTurn(src, pushed.slice(plain), at, next),
    ];
  });

  return new Map(places);
};

/** Lets a parser remember where it read each text, which its tokens do not say. */
export const followText = (
  parser: MarkdownIt,
): ((children: readonly Token[]) => readonly Piece[]) => {
  const visits = new WeakMap<StateInline, Visit[]>();
  const places = new WeakMap<StateInline, ReturnType<typeof placeTokens>>();
  const pieces = new WeakMap<readonly Token[], readonly Piece[]>();

  parser.inline.ruler.before('text', 'visit', (state, silent) => {
    if (!silent) {
      const seen = visits.get(state) ?? [];

      seen.push({ at: state.pos, count: state.tokens.length, isPending: state.pending !== '' });
      visits.set(state, seen);
    }

    return false;
  });

  parser.inline.ruler2.before('balance_pairs', 'place', (state) => {
    places.set(state, placeTokens(state, visits.get(state) ?? []));
  });

  // The marks of emphasis have no text any more, and texts beside each other are still apart.
  parser.inline.ruler2.before('fragments_join', 'collect', (state) => {
    const found = state.tokens.flatMap((token) => {
      const place = places.get(state)?.get(token);
      const size = shownText(token).length;

      return place && size > 0 ? [{ ...place, size }] : [];
    });

    pieces.set(state.tokens, found);
  });

  return (children) => pieces.get(children) ?? [];
};

/** Says where the lines of a text are in the source, unless one was written in another way. */
export const findLines = (
  text: string,
  lines: readonly string[],
  first: number,
): readonly Spot[] | undefined => {
  const spots = text.split('\n').map((part, index) => ({
    line: first + index,
    // Marks of lists and quotes can be before it.
    column: lines[first + index]?.lastIndexOf(part) ?? -1,
  }));

  return spots.some(({ column }) => column === -1) ? undefined : spots;
};

/** Says where the characters of a text were written, from the places of its lines. */
export const originsIn = (
  text: string,
  spots: readonly Spot[],
  pieces: readonly Piece[],
): readonly Origin[] => {
  const starts = [0, ...Array.from(text.matchAll(/\n/gu), ({ index }) => index + 1)];

  const spotAt = (at: number): Spot => {
    const row = starts.findLastIndex((start) => start <= at);
    const { line, column } = spots[row] ?? { line: 0, column: 0 };

    return { line, column: column + at - (starts[row] ?? 0) };
  };

  return pieces.flatMap(({ size, at, end }): Origin[] => {
    if (end - at !== size) {
      return [{ size, from: spotAt(at), to: spotAt(end) }];
    }

    let start = at;

    return text
      .slice(at, end)
      .split(/(\n)/u)
      .filter((part) => part !== '')
      .map((part) => {
        const from = spotAt(start);
        const width = part === '\n' ? 0 : part.length;

        start += part.length;

        return { size: part.length, from, to: { ...from, column: from.column + width } };
      });
  });
};

/** How the text of a cell is written in a table. */
export const writtenCell = (text: string): string => text.replaceAll('|', '\\|');

/** The same for a cell of a table, where each `|` was written as `\|`. */
export const originsInCell = (
  text: string,
  spot: Spot,
  pieces: readonly Piece[],
): readonly Origin[] =>
  originsIn(text, [spot], pieces).flatMap((origin): Origin[] => {
    const { line } = origin.from;
    const start = origin.from.column - spot.column;
    const end = origin.to.column - spot.column;
    const isSame = end - start === origin.size;
    const parts = isSame ? text.slice(start, end).split(/(\|)/u) : [text.slice(start, end)];
    let at = start;

    return parts
      .filter((part) => part !== '')
      .map((part) => {
        const from = spot.column + writtenCell(text.slice(0, at)).length;

        at += part.length;

        const to = spot.column + writtenCell(text.slice(0, at)).length;

        return {
          size: isSame ? part.length : origin.size,
          from: { line, column: from },
          to: { line, column: to },
        };
      });
  });

/** The same for a text that is shown as it was written. */
export const originsOfText = (
  text: string,
  lines: readonly string[],
  first: number,
): readonly Origin[] | undefined => {
  const spots = findLines(text, lines, first);

  return spots && originsIn(text, spots, [{ size: text.length, at: 0, end: text.length }]);
};

/**
 * Says where the cells of a table of fields were written. The table has all keys in a row and their
 * values below, and the source has a key with its value on each line.
 */
export const originsOfFields = (
  cells: readonly string[],
  lines: readonly string[],
  first: number,
): readonly Origin[] => {
  const middle = cells.indexOf('\n');
  let last: Spot = { line: first, column: 0 };

  return cells.map((cell, index): Origin => {
    if (index % 2 === 1) {
      return { size: cell.length, from: last, to: last };
    }

    const isKey = index < middle;
    const line = first + (isKey ? index : index - middle - 1) / 2;
    const written = lines[line] ?? '';
    const key = cells[(line - first) * 2] ?? '';
    const colon = written.indexOf(':', Math.max(0, written.indexOf(key)) + key.length);
    const after = isKey ? 0 : colon + 1;
    const found = written.indexOf(cell, after);
    // A value with escaped characters stands for all of it.
    const isSame = found !== -1;
    const from = { line, column: isSame ? found : after };
    const to = { line, column: isSame ? found + cell.length : written.length };

    last = to;

    return { size: cell.length, from, to };
  });
};
