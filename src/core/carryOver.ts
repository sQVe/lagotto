type Pair = readonly [before: number, after: number];

/** Where each line that occurs once is. */
const singles = (lines: readonly string[]) => {
  const places = new Map<string, number>();
  const repeated = new Set<string>();

  for (const [place, line] of lines.entries()) {
    if (places.has(line)) {
      repeated.add(line);
    }

    places.set(line, place);
  }

  repeated.forEach((line) => places.delete(line));

  return places;
};

/** Keeps the most pairs that rise on both sides, so a line that moved is not one of them. */
const rising = (pairs: readonly Pair[]) => {
  /** For each length, the place of the pair that ends such a row with the lowest number. */
  const ends: number[] = [];
  const previous: (number | undefined)[] = [];

  for (const [place, [before]] of pairs.entries()) {
    let low = 0;
    let high = ends.length;

    while (low < high) {
      const middle = Math.floor((low + high) / 2);

      if ((pairs[ends[middle] ?? 0]?.[0] ?? 0) < before) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }

    previous.push(ends[low - 1]);
    ends[low] = place;
  }

  const kept: Pair[] = [];

  for (let place = ends.at(-1); place !== undefined; place = previous[place]) {
    const pair = pairs[place];

    if (pair) {
      kept.push(pair);
    }
  }

  return kept.toReversed();
};

/**
 * Finds each line of a later diff in an earlier one, or nothing when that is not certain. Lines that
 * occur once in both are certain. Those between two of them are too, when none of them changed.
 */
export const carryOver = (
  before: readonly string[],
  after: readonly string[],
): readonly (number | undefined)[] => {
  if (before.length === after.length && after.every((line, place) => line === before[place])) {
    return Array.from(after.keys());
  }

  const old = singles(before);

  const pairs = Array.from(singles(after)).flatMap(([line, place]): Pair[] => {
    const match = old.get(line);

    return match === undefined ? [] : [[match, place]];
  });

  const found = Array.from(after, (): number | undefined => undefined);
  let from: Pair = [-1, -1];

  for (const to of [...rising(pairs), [before.length, after.length] as const]) {
    const size = to[1] - from[1];
    const [start, first] = from;

    const isSame =
      to[0] - start === size &&
      after.slice(first + 1, to[1]).every((line, place) => line === before[start + 1 + place]);

    const certain = isSame ? size : 1;

    for (let step = 1; step < certain; step++) {
      found[first + step] = start + step;
    }

    if (to[1] < after.length) {
      found[to[1]] = to[0];
    }

    from = to;
  }

  return found;
};
