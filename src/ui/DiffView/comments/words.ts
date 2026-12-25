import type { LineRange } from '../../../core/lineRanges.ts';
import { newSpan, oldSpan } from '../layout/rowLines.ts';
import type { Row } from '../prose/markdown.ts';
import type { Origin, Spot } from '../prose/origins.ts';
import type { Covered } from './lines.ts';

type Version = Covered['under'];

/** Where a selection starts in the text of its first row, and ends in that of its last one. */
export interface Cut {
  readonly from: number;
  readonly to: number;
}

/** A character of a row, and where one version of the document has it. */
interface Character {
  readonly at: number;
  readonly isSpace: boolean;
  readonly from: Spot;
  readonly to: Spot;
}

const ownVersion = (row: Row): Version => (row.block === 'del' ? 'old' : 'new');

const originsOf = (row: Row, version: Version) =>
  version === ownVersion(row) ? row.origins : row.before?.origins;

const spotsOf = ({ size, from, to }: Origin) => {
  const isSame = from.line === to.line && to.column - from.column === size;

  return Array.from({ length: size }, (_, step) =>
    isSame
      ? {
          from: { ...from, column: from.column + step },
          to: { ...from, column: from.column + step + 1 },
        }
      : { from, to },
  );
};

/** The characters of a version in a row, which can show both. None when their places are unknown. */
const charactersOf = (row: Row, version: Version): readonly Character[] => {
  const spots = (originsOf(row, version) ?? []).flatMap(spotsOf);
  const other = version === 'old' ? 'ins' : 'del';
  let at = 0;

  const shown = row.parts.flatMap(({ text, tag }) => {
    const start = at;

    at += text.length;

    return tag === other
      ? []
      : Array.from({ length: text.length }, (_, step) => ({
          at: start + step,
          isSpace: text.charAt(step).trim() === '',
        }));
  });

  return shown.length === spots.length
    ? shown.flatMap((one, place) => {
        const spot = spots[place];

        return spot ? [{ ...one, ...spot }] : [];
      })
    : [];
};

/** The first and last character of the text in a part of a row, without the space around it. */
const endsOf = (row: Row, version: Version, { from, to }: Cut) => {
  // A table of front matter shows its text in another order than the source.
  const all = charactersOf(row, version)
    .filter(({ isSpace }) => !isSpace)
    .toSorted((a, b) => a.from.line - b.from.line || a.from.column - b.from.column);

  const inside = all.filter(({ at }) => at >= from && at < to);
  const [first] = inside;
  const between = first ? all.slice(all.indexOf(first)) : [];
  // Two cells of that table can have others between them in the source.
  const isUnbroken = inside.every((one, place) => one === between[place]);
  const last = inside.at(-1);

  return first && last
    ? { first, last, isFromStart: first === all[0], isToEnd: last === all.at(-1), isUnbroken }
    : undefined;
};

/** Removed words in an edited paragraph are only in the old version. */
const versionIn = (rows: readonly Row[], cut: Cut): Version | undefined => {
  const [row, ...others] = rows;

  if (!row) {
    return undefined;
  }

  const own = ownVersion(row);

  if (others.length > 0) {
    return others.every((other) => ownVersion(other) === own) ? own : undefined;
  }

  return ([own, 'old'] as const).find((version) => endsOf(row, version, cut) !== undefined);
};

/** Where the selected text starts and ends in the source. None when it is all of it, or in parts. */
const bounds = (rows: readonly Row[], version: Version, { from, to }: Cut) => {
  const isOne = rows.length === 1;
  const inFirst = { from, to: isOne ? to : Infinity };
  const inLast = { from: isOne ? from : 0, to };
  const [start] = rows.slice(0, 1).flatMap((row) => endsOf(row, version, inFirst) ?? []);
  const [end] = rows.slice(-1).flatMap((row) => endsOf(row, version, inLast) ?? []);

  if (!start || !end) {
    return undefined;
  }

  // Old words of an edited paragraph are never all of it.
  const isOwn = rows.every((row) => ownVersion(row) === version);
  const isAll = isOwn && start.isFromStart && end.isToEnd;
  const isExact = start.isUnbroken && end.isUnbroken && !isAll;

  return isExact ? { from: start.first.from, to: end.last.to } : undefined;
};

/** Narrows what a comment is about to the selected words, unless they are all or have no place. */
export const cutWords = (
  rows: readonly Row[],
  { lines }: Covered,
  cut: Cut,
): Covered | undefined => {
  const version = versionIn(rows, cut);
  const found = version && bounds(rows, version, cut);

  if (!found) {
    return undefined;
  }

  const { from, to } = found;
  const first = from.line + 1;
  const last = to.line + 1;
  const [, ...later] = lines[version];
  const above = lines[version].slice(0, -1);

  // The lines of the first and last row can hold more than the selected ones.
  const ranges: readonly LineRange[] =
    later.length === 0
      ? [[first, last]]
      : above
          .concat([[later.at(-1)?.[0] ?? last, last]])
          .map(([start, end], place) => [place === 0 ? first : start, end]);

  return {
    lines: { old: [], new: [], [version]: ranges },
    characters: [from.column, to.column],
    under: version,
  };
};

const isInOrder = (a: Spot, b: Spot) =>
  a.line === b.line ? a.column <= b.column : a.line < b.line;

const isAt = (a: Spot, b: Spot) => a.line === b.line && a.column === b.column;

/** Whether a row shows some of the lines of a comment, in its version. */
const showsLines = (row: Row, { lines, under }: Covered) => {
  const span = under === 'old' ? oldSpan(row) : newSpan(row);

  return lines[under].some(
    ([from, to]) => span !== undefined && span.start < to && span.end >= from,
  );
};

/** The parts of the text of a row that a comment on characters is about. */
export const wordsIn = (
  row: Row,
  comment: Covered,
): readonly (readonly [from: number, to: number])[] => {
  const { lines, characters, under } = comment;

  if (!characters || !showsLines(row, comment)) {
    return [];
  }

  const start = { line: (lines[under][0]?.[0] ?? 0) - 1, column: characters[0] };
  const end = { line: (lines[under].at(-1)?.[1] ?? 0) - 1, column: characters[1] };

  // What takes no room in the source, such as the space between two cells, has to be inside.
  const inside = charactersOf(row, under).filter(
    ({ from, to }) => isInOrder(start, from) && isInOrder(to, end) && !isAt(from, end),
  );

  const found: [number, number][] = [];

  for (const { at } of inside) {
    const open = found.at(-1);

    if (open?.[1] === at) {
      open[1]++;
    } else {
      found.push([at, at + 1]);
    }
  }

  return found;
};
