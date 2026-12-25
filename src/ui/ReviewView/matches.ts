import type { Found } from '../../core/review.ts';
import {
  countMatches,
  firstMatchFrom,
  matchAt,
  matchIn,
  openAtFirst,
} from '../textSearch/textSearch.ts';
import type { Ready } from './definition.ts';
import { moveTo, recentAfter } from './moving.ts';

/** The line that holds the current match, which need not be in the file on screen. */
export const lineAt = ({
  found,
  at,
}: Pick<Ready, 'found' | 'at'>): (typeof Found.Type)['lines'][number] | undefined => {
  const lines = found?.lines ?? [];

  return lines[matchAt(lines, at)?.row ?? 0];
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

/**
 * Keeps the reader where they are when the same search has a new answer, because the diff now shows
 * other lines. When the current match is gone, the first one of its file takes over, or else of the
 * file on screen.
 */
export const keepMatch = (
  model: Ready,
  { found }: Pick<Ready, 'found'>,
): Pick<Ready, 'at' | 'openMatches'> | undefined => {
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

  const row = lines.indexOf(sameMatch(lines, line) ?? line);

  // The limit can cut the last line short.
  const isGone = nth >= (lines[row]?.count ?? 0);
  const at = isGone ? firstMatchFrom(lines, model.order, near) : matchIn(lines, row) + nth;
  const known = new Set(model.found.lines.map(({ file }) => file));
  const added = openAtFirst(lines, model.closed).filter((file) => !known.has(file));

  return { at, openMatches: [...model.openMatches, ...added] };
};

/** Makes a match the current one and goes to it, or only to its file while that stays closed. */
export const showMatch = (model: Ready, at: number, closed: readonly number[] = []): Ready => {
  const line = lineAt({ ...model, at });

  if (!line) {
    return { ...model, at };
  }

  const act = closed.includes(line.file) ? 'visit' : 'match';

  return moveTo({ ...model, at }, act, line.file);
};

/** Wrap in either direction and open the file. Stop on stale results or a hidden match. */
export const goToMatch = (model: Ready, at: number): Ready => {
  const lines = model.found?.lines ?? [];
  const total = countMatches(lines);

  if (total === 0 || model.found?.outdated === true) {
    return model;
  }

  const shown = showMatch(model, (at + total) % total);
  const { selected } = shown;

  if (!model.listed.includes(selected)) {
    return model;
  }

  const openMatches = model.openMatches.includes(selected)
    ? model.openMatches
    : [...model.openMatches, selected];

  return { ...shown, openMatches, recent: recentAfter(model, selected) };
};
