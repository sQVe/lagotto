import { expect, it } from 'vitest';

import { scroller } from './scroller.ts';

/** A page as high as the review, which like in a browser never stays scrolled past its end. */
const openPage = (clientHeight: number) => {
  const track = { style: { height: '0px' } };
  let scrollTop = 0;

  const node = {
    clientHeight,
    get scrollTop() {
      scrollTop = Math.min(scrollTop, Number.parseFloat(track.style.height) - clientHeight);

      return scrollTop;
    },
    set scrollTop(top) {
      scrollTop = top;
    },
  };

  // SAFETY: Only the height and the place of the scroll bar are used.
  return { node: node as HTMLElement, track: track as HTMLElement };
};

it('follows the end of a review that gets shorter while it is drawn', () => {
  const plan = { blocks: [], headers: [], starts: new Map<number, number>(), pages: [], top: 1000 };
  const laid = { plan };
  const scrolling = scroller({ ...openPage(200), laid, moved: () => undefined });

  scrolling.resize();
  scrolling.seek(800);

  const seen = scrolling.during({ top: 800, physicalTop: 800, height: 200 }, () => {
    laid.plan = { ...plan, top: 950 };
    scrolling.resize();

    return [scrolling.scrollPosition(), scrolling.physicalScrollTop()];
  });

  expect(seen).toEqual([750, 750]);
});
