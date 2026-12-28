import type { Found } from '../../core/review.ts';
import { hasLeft, leaveDiff } from '../beside/beside.ts';
import {
  countMatches,
  firstMatchFrom,
  matchAt,
  matchIn,
  openAtFirst,
} from '../textSearch/textSearch.ts';
import type { Ready } from './definition.ts';
import { goInto } from './moving.ts';

/** The matches to mark in the diff, and the current one. */
type Search = NonNullable<ReturnType<typeof matchAt>> &
  Pick<typeof Found.Type, 'lines'> & {
    readonly query: string;
  };

/** The line that holds the current match, which need not be in the file on screen. */
const lineAt = ({
  found,
  at,
}: Pick<Ready, 'found' | 'at'>): (typeof Found.Type)['lines'][number] | undefined => {
  const lines = found?.lines ?? [];

  return lines[matchAt(lines, at)?.row ?? 0];
};

export const showsSearch = ({ beside }: Pick<Ready, 'beside'>): boolean =>
  beside.open && beside.place.kind === 'search';

/** Marks the matches in the diff while the reader sees the search. */
export const searchIn = ({
  found,
  at,
  beside,
}: Pick<Ready, 'found' | 'at' | 'beside'>): { readonly search?: Search } => {
  const place = found && showsSearch({ beside }) ? matchAt(found.lines, at) : undefined;

  return found && place ? { search: { query: found.query, lines: found.lines, ...place } } : {};
};

/** Whether a line has its number in the old version. */
const isOld = ({ kind }: { readonly kind: string }) => kind === 'removed';

/** Finds a line among newer matches. An edit above moves it, so its text comes before its number. */
const sameMatch = (
  lines: (typeof Found.Type)['lines'],
  line: (typeof Found.Type)['lines'][number],
) => {
  const own = lines.filter((other) => other.file === line.file && isOld(other) === isOld(line));
  const alike = own.filter(({ excerpt }) => excerpt.join('') === line.excerpt.join(''));
  const distance = (other: typeof line) => Math.abs(other.line - line.line);
  const [closest] = alike.toSorted((a, b) => distance(a) - distance(b));

  return closest ?? own.find((other) => other.line === line.line);
};

/** The same match among newer ones. The limit can cut its line short, and then it is gone. */
const findAgain = (
  lines: (typeof Found.Type)['lines'],
  line: (typeof Found.Type)['lines'][number],
  nth: number,
) => {
  const row = lines.indexOf(sameMatch(lines, line) ?? line);

  return nth < (lines[row]?.count ?? 0) ? matchIn(lines, row) + nth : undefined;
};

/** Opens the files in the list that the same search did not find before. */
const openAlso = ({ found, openMatches, closed }: Ready, lines: (typeof Found.Type)['lines']) => {
  const known = new Set(found?.lines.map(({ file }) => file));

  return [...openMatches, ...openAtFirst(lines, closed).filter((file) => !known.has(file))];
};

/**
 * Keeps the reader where they are when the same search has a new answer, because the diff now shows
 * other lines. When the current match is gone, the first one of its file takes over, or else of the
 * file on screen.
 */
export const keepMatch = (
  model: Ready,
  { found }: Pick<Ready, 'found'>,
): Pick<Ready, 'at' | 'atMatch' | 'openMatches'> | undefined => {
  const line = lineAt(model);

  if (!found || !line || model.found?.query !== found.query) {
    return undefined;
  }

  const { lines } = found;

  const near = [line.file, model.selected].find((index) =>
    lines.some(({ file }) => file === index),
  );

  if (near === undefined) {
    return undefined;
  }

  const nth = matchAt(model.found.lines, model.at)?.nth ?? 0;

  const again = findAgain(lines, line, nth);

  return {
    at: again ?? firstMatchFrom(lines, model.order, near),
    atMatch: model.atMatch && again !== undefined,
    openMatches: openAlso(model, lines),
  };
};

/**
 * Goes to a match, round and round. The first one of a search remembers where the reader was, so that
 * one step back undoes them all.
 */
export const goToMatch = (model: Ready, wanted: number): Ready => {
  const { found, beside, selected } = model;
  const total = countMatches(found?.lines ?? []);

  if (!found || total === 0 || found.outdated === true) {
    return model;
  }

  const at = (wanted + total) % total;
  const line = lineAt({ found, at });

  if (!line) {
    return model;
  }

  const { file } = line;
  const by = 'search ' + found.query;
  const isOpen = model.openMatches.includes(file);
  const openMatches = isOpen ? model.openMatches : [...model.openMatches, file];
  const next = { ...goInto(model, file), at, atMatch: true, openMatches, act: 'match' as const };

  return hasLeft(beside, by)
    ? next
    : { ...next, act: 'leaveForMatch', beside: leaveDiff(beside, selected, by) };
};
