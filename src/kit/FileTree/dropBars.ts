import { shiftOf } from './dropPlace.ts';
import type { Dragged, DropTarget } from './dropPlace.ts';

/** A list that files can be dropped in, also while it has none. */
export interface DropList {
  readonly section: string;
  /** What the row in hand says over it. */
  readonly label: string;
  readonly icon: string;
  /** Whether the reader sorts it by hand. */
  readonly sorted: boolean;
}

/** Stands in for the heading of a list that is out of sight or has no files yet. */
export interface Bar {
  readonly section: string;
  readonly element: HTMLElement;
  /** Whether a drop there does something. */
  readonly takes: boolean;
}

/** The lists during a drag, and where a drop would go. */
export interface DropLists {
  readonly dragged: Dragged;
  readonly places: ReadonlyMap<string, number>;
  readonly lists: readonly DropList[];
  readonly bars: readonly Bar[];
  /** The open place in the sorted list. It stays open, so nothing slides away below the pointer. */
  open: number | undefined;
  target: DropTarget | undefined;
  /** Whether the target is a bar, which has no places. */
  isBar: boolean;
}

/** A heading at a height in rows, and the edge that it is kept at. */
export interface PlacedBar {
  readonly bar: Bar;
  readonly top: number;
  readonly edge: '' | 'bottom' | 'top';
}

/** Heights on screen are not always whole pixels. */
const sliver = 0.02;

export const makeBar = (section: string, takes: boolean, isMissing: boolean): Bar => {
  const element = document.createElement('div');

  element.className = 'dropBar';
  element.textContent = section;
  element.hidden = true;
  element.toggleAttribute('data-missing', isMissing);

  return { section, element, takes };
};

export const isShown = (element: HTMLElement): boolean => !element.hasAttribute('hidden');

export const isMissing = ({ places }: DropLists, section: string): boolean =>
  !places.has(section + '/');

/** How many rows the list makes room for above it. A list that takes a file there opens a place. */
export const rowsAbove = (now: DropLists): number => {
  const { sorted } = now.dragged;

  if (!now.bars.some(({ section }) => section === sorted) || !isMissing(now, sorted)) {
    return 0;
  }

  return now.target?.section === sorted ? 2 : 1;
};

/** The list without files that belongs between two others, and the row that it goes before. */
export const findBetween = ({
  bars,
  lists: all,
  places,
  dragged,
}: DropLists): { readonly bar: Bar; readonly at: number } | undefined => {
  for (const bar of bars) {
    const { section } = bar;
    const later = all.slice(all.findIndex((list) => list.section === section) + 1);

    const at = later.map((list) => places.get(list.section + '/')).find((row) => row !== undefined);

    if (section !== dragged.sorted && !places.has(section + '/') && at !== undefined) {
      return { bar, at };
    }
  }

  return undefined;
};

/** By how many rows a row is away from its place. */
export const shiftNow = (now: DropLists, place: number): number => {
  const { dragged, open, target, isBar } = now;
  const between = findBetween(now);
  const shift = shiftOf(dragged, open, place);

  if (!between || place < between.at) {
    return shift;
  }

  return shift + (isBar && target?.section === between.bar.section ? 2 : 1);
};

export const isOpenBar = ({ isBar, target }: DropLists, section: string): boolean =>
  isBar && target?.section === section;

/** How many rows headings take, with the place that is open below one. */
const rowsOf = (now: DropLists, bars: readonly Bar[]) =>
  bars.length + (bars.some(({ section }) => isOpenBar(now, section)) ? 1 : 0);

/** How many rows from the top the heading of a list belongs, as far as the list is scrolled. */
const naturalTop = (now: DropLists, section: string, scrolled: number) => {
  const { dragged, open, places, bars } = now;
  const place = places.get(section + '/');
  const from = rowsAbove(now) - scrolled;

  if (place !== undefined) {
    return from + place + shiftNow(now, place);
  }

  if (section === dragged.sorted) {
    return 0;
  }

  const between = findBetween(now);

  if (between?.bar.section === section) {
    return from + between.at + shiftOf(dragged, open, between.at);
  }

  const count = dragged.rows.length;
  const own = bars.findIndex((bar) => bar.section === section);

  const before = bars
    .slice(0, own)
    .filter((bar) => bar !== between?.bar && bar.section !== dragged.sorted)
    .filter((bar) => isMissing(now, bar.section));

  return from + count + shiftNow(now, count) + rowsOf(now, before);
};

/**
 * Where a heading goes, so that it stays in sight between the ones above and below it. How far the
 * list is scrolled and how high it is are in rows.
 */
export const placeOf = (now: DropLists, bar: Bar, scrolled: number, height: number): PlacedBar => {
  const place = now.bars.indexOf(bar);
  const above = now.bars.slice(0, place);
  const missing = above.filter(({ section }) => isMissing(now, section));
  const highest = above.length - missing.length + rowsOf(now, missing);
  const below = now.bars.slice(place).filter(({ takes }) => takes);
  const lowest = height - rowsOf(now, below);
  const natural = naturalTop(now, bar.section, scrolled);

  if (natural < highest - sliver) {
    return { bar, top: highest, edge: 'top' };
  }

  return bar.takes && natural > lowest + sliver
    ? { bar, top: Math.max(highest, lowest), edge: 'bottom' }
    : { bar, top: natural, edge: '' };
};
