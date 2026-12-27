interface ReviewedFile {
  readonly path: string;
  readonly from?: string;
  readonly status: string;
}

interface VersionedFile extends ReviewedFile {
  /** Differs from the one before when the diff does. */
  readonly version?: string;
}

/** Says which file of a newer review each file of an older one is. */
export interface SameFiles {
  readonly now: (before: number) => number | undefined;
  readonly allNow: (before: readonly number[]) => readonly number[];
  /** Whether the older review has a file too. */
  readonly isKnown: (now: number) => boolean;
}

/** A file that Git stopped tracking is listed twice, as deleted and as new. */
export const keyOf = ({ path, status }: ReviewedFile): string =>
  (status === 'D' ? '-' : '+') + path;

/** Finds files by their path, or by their new one after a rename. */
export const sameFiles = (
  before: readonly ReviewedFile[],
  after: readonly ReviewedFile[],
): SameFiles => {
  const byKey = new Map(after.map((file, index) => [keyOf(file), index]));
  const byPath = new Map(after.map(({ path }, index) => [path, index]));

  const renamed = new Map(
    after.flatMap(({ from }, index) => (from === undefined ? [] : [[from, index] as const])),
  );

  const places = before.map(
    (file) => byKey.get(keyOf(file)) ?? byPath.get(file.path) ?? renamed.get(file.path),
  );

  const known = new Set(places);

  return {
    now: (index) => places[index],
    allNow: (indices) => Array.from(new Set(indices.flatMap((index) => places[index] ?? []))),
    isKnown: (index) => known.has(index),
  };
};

/** Finds a file of an older review in a newer one, while its diff there is still the same. */
export const sameDiff = (
  before: VersionedFile,
  after: readonly VersionedFile[],
): number | undefined => {
  const index = sameFiles([before], after).now(0);
  const version = index === undefined ? undefined : after[index]?.version;

  return version !== undefined && version === before.version ? index : undefined;
};

/** Finds files of an older review among those that the newer one lists. */
export const stillListed = (
  { now }: Pick<SameFiles, 'now'>,
  listed: readonly number[],
): SameFiles['now'] => {
  const isListed = new Set(listed);

  return (index) => {
    const own = now(index);

    return own !== undefined && isListed.has(own) ? own : undefined;
  };
};

/** The place of a file in the newer review, or of the next one that is still there, or the last. */
export const nearestNow = (
  { now }: Pick<SameFiles, 'now'>,
  order: readonly number[],
  index: number,
): number | undefined => {
  const own = now(index);

  if (own !== undefined) {
    return own;
  }

  const start = order.indexOf(index);
  const after = order.slice(start + 1).flatMap((other) => now(other) ?? []);
  const above = order.slice(0, Math.max(0, start)).flatMap((other) => now(other) ?? []);

  return after[0] ?? above.at(-1);
};
