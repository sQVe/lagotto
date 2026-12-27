import { Schema } from 'effect';

import { savedFormat } from '../savedFile/format.ts';

const Load = Schema.Struct({
  id: Schema.String.check(Schema.isPattern(/^[\da-f-]{36}$/u)),
  /** When the reader got it on screen. */
  opened: Schema.Finite,
  /** The commit that its patch starts from. */
  base: Schema.String,
  /** The commit that was checked out. */
  head: Schema.String,
  /** Differs from that of another load when the patch or its base does. */
  print: Schema.String,
});

type Load = typeof Load.Type;

const Copy = Schema.Struct({
  /** The load that was on screen. */
  load: Schema.String,
  /** Differs from that of another copy when the comments do. */
  print: Schema.String,
});

const Loads = Schema.Struct({
  /** In the order they were loaded. */
  loads: Schema.Array(Load),
  /** The last copies of comments, each with other comments than the one before. */
  copies: Schema.Array(Copy),
});

export type Loads = typeof Loads.Type;

const version = 1;

export const loadsFormat = savedFormat<Loads>(version, new Map([[version, Loads]]));

export const noLoads: Loads = { loads: [], copies: [] };

const mostKept = 5;

const placeOf = ({ loads }: Loads, id: string) => loads.findIndex((load) => load.id === id);

/** Where a load belongs. Another window can have saved a later one first. */
const nextPlace = ({ loads }: Loads, { opened }: Load) =>
  loads.findLastIndex((load) => load.opened <= opened) + 1;

/** The load beside which this one would say nothing new. */
export const sameLoad = (saved: Loads, load: Load): Load | undefined => {
  const next = nextPlace(saved, load);

  return saved.loads
    .slice(Math.max(0, next - 1), next + 1)
    .find(({ print }) => print === load.print);
};

/** Adds a load, unless the one beside it has the same changes. */
export const addLoad = (saved: Loads, load: Load): Loads => {
  if (sameLoad(saved, load)) {
    return saved;
  }

  const next = nextPlace(saved, load);
  const all = saved.loads.toSpliced(next, 0, load);
  // An older copy only counted while nothing was loaded after the last one.
  const copies = next === saved.loads.length ? saved.copies.slice(-1) : saved.copies;
  const copied = new Set(copies.map((copy) => copy.load));
  const loads = all.filter(({ id }, place) => all.length - place <= mostKept || copied.has(id));

  return { loads, copies };
};

/** Notes which load was on screen when the reader copied comments. Copying the same ones again says nothing new. */
export const noteCopy = (saved: Loads, copy: typeof Copy.Type): Loads => {
  const place = placeOf(saved, copy.load);

  if (place === -1 || saved.copies.at(-1)?.print === copy.print) {
    return saved;
  }

  const older = saved.copies.filter(({ load }) => placeOf(saved, load) < place);

  return { ...saved, copies: [...older.slice(-1), copy] };
};

/** The load on screen when the reader last copied comments before this one. */
export const copiedBefore = (saved: Loads, id: string): Load | undefined => {
  const place = placeOf(saved, id);
  const copy = saved.copies.findLast(({ load }) => placeOf(saved, load) < place);

  return copy && saved.loads[placeOf(saved, copy.load)];
};

/** What to compare a load with. Without a copy of comments, that is the load before it. */
export const startOf = (saved: Loads, id: string): Load | undefined =>
  copiedBefore(saved, id) ?? saved.loads[placeOf(saved, id) - 1];
