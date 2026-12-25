import { isShown } from './dropBars.ts';
import type { Bar } from './dropBars.ts';

const scrollEdge = 64;
/** In a low window, some of the list between the edges has to hold still. */
const edgeShare = 0.25;
/** In pixels per millisecond. */
const fastestScroll = 0.72;

/** How fast the list scrolls while the pointer is near its top or bottom, between the headings. */
export const scrollSpeed = (list: HTMLElement | null, bars: readonly Bar[], y: number): number => {
  if (!list) {
    return 0;
  }

  const place = list.getBoundingClientRect();
  const shownBars = bars.filter(({ element }) => isShown(element));
  const heights = shownBars.map(({ element }) => element.getBoundingClientRect());
  const middle = place.top + place.height / 2;
  const ends = heights.filter((bar) => bar.top < middle).map((bar) => bar.bottom);
  const starts = heights.filter((bar) => bar.top >= middle).map((bar) => bar.top);
  const top = Math.max(place.top, ...ends);
  const bottom = Math.min(place.bottom, ...starts);
  const reach = Math.max(1, Math.min(scrollEdge, (bottom - top) * edgeShare));
  const above = top + reach - y;
  const below = y - (bottom - reach);
  const near = Math.max(above, below, 0) / reach;

  return Math.sign(below - above) * Math.min(1, near) * fastestScroll;
};
