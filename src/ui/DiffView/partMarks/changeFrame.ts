import { pixels } from '../../../kit/style/rowHeights.ts';
import type { StopList } from '../layout/stopList.ts';
import { isPending } from '../layout/stops.ts';
import type { Stop } from '../layout/stops.ts';
import type { MountedBlocks } from '../mounted.ts';
import type { PartMarks } from './partMarks.ts';
import type { StopDepths } from './stopDepths.ts';

interface Context {
  readonly canvas: HTMLElement;
  readonly mounted: MountedBlocks;
  readonly marks: Pick<PartMarks, 'endOf'>;
  readonly stops: Pick<StopList, 'after'>;
  readonly depths: Pick<StopDepths, 'bottomOf' | 'depthOf'>;
}

/** The line around the current change, across both columns. */
export interface ChangeFrame {
  /** Puts it around a change. It measures the drawn code, so call it after a draw. */
  readonly place: (stop: Stop | undefined) => void;
}

export const changeFrame = ({ canvas, mounted, marks, stops, depths }: Context): ChangeFrame => {
  // Placed as the page is, because the browser puts each page at a whole pixel of the screen, and the
  // lines in it follow. Placed by itself, the frame would be a pixel off at some scroll positions.
  const page = document.createElement('div');
  const frame = document.createElement('div');

  page.className = 'framedPage';
  frame.className = 'changeFrame';
  frame.hidden = true;
  frame.setAttribute('aria-hidden', 'true');
  page.append(frame);
  canvas.append(page);

  const topOf = (stop: Stop) => stop.block.top + depths.depthOf(stop);

  /** Where a change starts and ends in the review. Until its page is read, it ends before the next. */
  const spanOf = (stop: Stop) => {
    const { block } = stop;
    const end = marks.endOf(stop) ?? (block.rows === undefined ? stop : undefined);

    if (end) {
      return { top: topOf(stop), bottom: end.block.top + depths.bottomOf(end), end };
    }

    const next = stops.after(stop);

    return { top: topOf(stop), bottom: next ? topOf(next) : Infinity, end: next };
  };

  /** What is drawn of a file, and how far the canvas is moved against the review. */
  const drawnOf = (index: number) => {
    let top = Infinity;
    let bottom = -Infinity;
    let shift = 0;

    for (const { block, top: place } of mounted.values()) {
      if (block.index === index && block.page >= 0 && place !== undefined) {
        top = Math.min(top, block.top);
        bottom = Math.max(bottom, block.top + block.height);
        shift = block.top - place;
      }
    }

    return { top, bottom, shift };
  };

  return {
    place(stop): void {
      if (!stop || isPending(stop)) {
        frame.hidden = true;

        return;
      }

      const drawn = drawnOf(stop.block.index);
      const span = spanOf(stop);
      // A change can be far taller than what is drawn of it.
      const top = Math.max(span.top, drawn.top);
      const bottom = Math.min(span.bottom, drawn.bottom);

      frame.hidden = top >= bottom;

      if (!frame.hidden) {
        // Of a change on several pages, the end can be on screen without the start.
        const start = top === span.top ? stop.block.top : (span.end ?? stop).block.top;

        page.style.top = pixels(start - drawn.shift);
        frame.style.top = pixels(top - start);
        frame.style.height = pixels(bottom - top);
      }
    },
  };
};
