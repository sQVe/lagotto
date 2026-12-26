import { Schema } from 'effect';

import { fingerprint } from '../changedLines.ts';
import type { ChangedLines } from '../changedLines.ts';
import { addLines, holdsLine, LineRanges, linesFrom, removeLines } from '../lineRanges.ts';

type IsSeen = (index: number) => boolean;

/** The lines that the reader viewed in one version of a file, whatever that was compared with. */
export const SeenLines = Schema.Struct({
  /** Stands for all that the file held. */
  content: Schema.String,
  added: LineRanges,
  /**
   * The fingerprints of the removed lines, each after the number of the line that follows. Equal ones
   * are there as many times as they were removed in one place. When only some of those are viewed,
   * each says which one it is among all lines that were removed there.
   */
  removed: Schema.Array(Schema.String),
  /** The lines that were on screen as unchanged, although a diff without whitespace has them. */
  unchanged: Schema.optionalKey(Schema.Array(Schema.String)),
});

type SeenLines = typeof SeenLines.Type;

const byNumber = (one: number, other: number) => one - other;

const nameOf = ({ lines }: ChangedLines, index: number, place: number | undefined) =>
  place + ' ' + lines[index];

/** Names each removed line for when not all that are equal to it are viewed. */
const nameOneOf = ({ lines, places, nexts }: ChangedLines) => {
  const all = Array.from(places.keys()).filter((index) => (places[index] ?? 0) < 0);
  const byPlace = Map.groupBy(all, (index) => nexts?.[index]);
  const names = new Map<number, string>();

  for (const [next, indices] of byPlace) {
    const texts = indices.map((index) => lines[index]).join(' ');
    const block = fingerprint(texts);

    indices.forEach((index, order) =>
      names.set(index, [next, lines[index], order, block].join(' ')),
    );
  }

  return (index: number) => names.get(index) ?? '';
};

const nameOfAll = (name: string) => name.split(' ', 2).join(' ');

/** Finds the removed lines by where they were, because the same text can be removed twice. */
const removedIn = (changes: ChangedLines) => {
  const all = Array.from(changes.places.keys());
  const removed = all.filter((index) => (changes.places[index] ?? 0) < 0);

  return Map.groupBy(removed, (index) => nameOf(changes, index, changes.nexts?.[index]));
};

const countNames = (names: readonly string[]) => {
  const counts = new Map<string, number>();

  for (const name of names) {
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }

  return counts;
};

/** Which lines were on screen as changed. */
const findSeen = (seen: SeenLines, now: ChangedLines): readonly boolean[] => {
  const known = countNames(seen.removed);
  const nameOne = nameOneOf(now);

  const removed = Array.from(removedIn(now)).flatMap(([name, indices]) => {
    const isWhole = (known.get(name) ?? 0) >= indices.length;

    return indices.filter((index) => isWhole || known.has(nameOne(index)));
  });

  const isSeen = new Set(removed);

  return now.places.map((place, index) =>
    place < 0 ? isSeen.has(index) : holdsLine(seen.added, place),
  );
};

const isExtra = ({ lines, extra = 0 }: ChangedLines, index: number) =>
  index >= lines.length - extra;

/** Which lines are viewed. One that was only on screen as unchanged is not, once it is a change. */
export const viewedIn = (seen: SeenLines, now: ChangedLines): readonly boolean[] => {
  const unchanged = new Set(seen.unchanged);

  const isUnchanged = (index: number) =>
    isExtra(now, index) && unchanged.has(nameOf(now, index, now.places[index]));

  return findSeen(seen, now).map((is, index) => is || isUnchanged(index));
};

const updateAdded = (before: SeenLines['added'], { places }: ChangedLines, isSeen: IsSeen) => {
  const all = Array.from(places.keys());

  const addedIn = (indices: readonly number[]) => {
    const numbers = indices.map((index) => places[index] ?? 0).filter((place) => place > 0);

    return linesFrom([], numbers.toSorted(byNumber));
  };

  const left = all.filter((index) => !isSeen(index));
  const others = removeLines({ old: [], new: before }, addedIn(left));

  return addLines(others, addedIn(all.filter(isSeen))).new;
};

const updateRemoved = (
  before: readonly string[],
  changes: ChangedLines,
  isSeen: IsSeen,
  isUnmarked: IsSeen,
) => {
  const here = removedIn(changes);
  const saved = Map.groupBy(before, nameOfAll);
  const nameOne = nameOneOf(changes);
  const elsewhere = before.filter((name) => !here.has(nameOfAll(name)));

  const removed = Array.from(here).flatMap(([name, indices]) => {
    const ones = indices.filter(isSeen).map(nameOne);

    if (indices.some(isUnmarked)) {
      return ones;
    }

    // This diff cannot always tell which line a saved name is about, but another one can.
    const known = saved.get(name) ?? [];
    const isKnown = new Set(known);
    const others = ones.filter((one) => !isKnown.has(one));
    const count = known.filter((one) => one === name).length;
    const isWhole = ones.length === indices.length;
    const missing = isWhole ? Math.max(0, indices.length - count) : 0;
    const wholes = Array.from({ length: missing }, () => name);

    const added = isWhole ? wholes : others;

    return known.concat(added);
  });

  return [...elsewhere, ...removed];
};

/** Adds the viewed lines of a diff to those of the same version, and takes away the others. */
export const updateSeen = (
  before: SeenLines | undefined,
  changes: ChangedLines,
  {
    viewed,
    shown,
  }: {
    viewed: readonly boolean[];
    /** The lines that the mark is about and that are on screen as changed. */
    shown: readonly boolean[];
  },
): SeenLines | undefined => {
  const { content, places, nexts } = changes;

  if (content === undefined || !nexts) {
    return undefined;
  }

  const wasSeen = before ? findSeen(before, changes) : [];
  const wasViewed = before ? viewedIn(before, changes) : [];

  const isShown = (index: number) =>
    !isExtra(changes, index) || shown[index] === true || wasSeen[index] === true;

  const isViewed = (index: number) => viewed[index] === true;
  const isSeen = (index: number) => isViewed(index) && isShown(index);
  const isUnmarked = (index: number) => wasViewed[index] === true && !isViewed(index);

  const all = Array.from(places.keys());
  const nameAt = (index: number) => nameOf(changes, index, places[index]);
  const isSettled = (index: number) => isSeen(index) || isUnmarked(index);
  const settledNames = all.filter(isSettled).map(nameAt);
  const settled = new Set(settledNames);
  const hidden = all.filter((index) => isViewed(index) && !isShown(index)).map(nameAt);
  const known = (before?.unchanged ?? []).filter((name) => !settled.has(name));
  const unchanged = [...new Set([...known, ...hidden])];

  return {
    content,
    added: updateAdded(before?.added ?? [], changes, isSeen),
    removed: updateRemoved(before?.removed ?? [], changes, isSeen, isUnmarked),
    ...(unchanged.length > 0 ? { unchanged } : {}),
  };
};
