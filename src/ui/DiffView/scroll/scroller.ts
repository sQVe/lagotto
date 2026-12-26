import type { LaidOut } from '../layout/laidOut.ts';
import { canvasHeight, canvasScale, scrollLanding } from '../layout/reviewLayout.ts';

interface Context {
  readonly node: HTMLElement;
  /** What is as high as the review, or as high as the browser allows. */
  readonly track: HTMLElement;
  readonly laid: Pick<LaidOut, 'plan'>;
  /** The place changed by itself, and not because the reader scrolled. */
  readonly moved: () => void;
}

/** What is on screen while pages are drawn, read once because each read would lay them out. */
interface View {
  top: number;
  physicalTop: number;
  readonly height: number;
}

/** Scrolls through a review that can be higher than the browser allows an element to be. */
export interface Scroller {
  /** How many pixels of the review one pixel of the scroll bar stands for. */
  readonly scale: () => number;
  readonly maximum: () => number;
  readonly viewHeight: () => number;
  readonly physicalScrollTop: () => number;
  /** Where that was before the place last changed by itself. */
  readonly movedFrom: () => number;
  readonly scrollPosition: () => number;
  /** The place in the review for a place of the scroll bar. */
  readonly read: (physicalTop: number) => number;
  readonly seek: (top: number) => void;
  /** Gives the scroll bar the height of the review. */
  readonly resize: (force?: boolean) => void;
  readonly isDrawing: () => boolean;
  /** Answers from the view, and not from the page, until the action is done. */
  readonly during: <T>(view: View, action: () => T) => T;
}

// Zoom can lower Chromium’s canvas limit. Scale against the scroll range it actually exposes.
const canvasLimit = 30_000_000;
// Below this height Chromium does not clamp the canvas at normal zoom, avoiding a layout read.
const safeCanvasHeight = 4_000_000;

export const scroller = ({ node, track, laid, moved }: Context): Scroller => {
  const landing = scrollLanding();
  let scale = 1;
  let maximum = 0;
  let lastPlanTop = -1;
  let lastViewportHeight = -1;
  let activeView: View | undefined;
  let from = 0;

  const read = (physicalTop: number) => landing.read(physicalTop, scale, maximum);
  const viewHeight = () => activeView?.height ?? node.clientHeight;
  const physicalScrollTop = () => activeView?.physicalTop ?? node.scrollTop;

  const renewView = (view: View) => {
    view.physicalTop = node.scrollTop;
    view.top = read(node.scrollTop);
  };

  const seek = (top: number) => {
    from = physicalScrollTop();
    node.scrollTop = top / scale;
    landing.record(node.scrollTop, top);

    if (activeView) {
      renewView(activeView);
    }

    moved();
  };

  const resize = (force = false) => {
    const currentHeight = viewHeight();
    const { top } = laid.plan;

    if (!force && top === lastPlanTop && currentHeight === lastViewportHeight) {
      return;
    }

    lastPlanTop = top;
    lastViewportHeight = currentHeight;
    const height = canvasHeight(top, currentHeight);

    from = physicalScrollTop();

    maximum = height - currentHeight;
    track.style.height = Math.min(height, canvasLimit) + 'px';

    if (height <= safeCanvasHeight) {
      scale = 1;
    } else {
      scale = canvasScale(height, currentHeight, node.scrollHeight - currentHeight);
    }

    // The browser scrolls back when the review now ends above the bottom of the screen.
    if (activeView && activeView.top > maximum - 1) {
      renewView(activeView);
    }

    moved();
  };

  return {
    scale: () => scale,
    maximum: () => maximum,
    viewHeight,
    physicalScrollTop,
    movedFrom: () => from,
    scrollPosition: () => activeView?.top ?? read(node.scrollTop),
    read,
    seek,
    resize,
    isDrawing: () => activeView !== undefined,
    during<T>(view: View, action: () => T): T {
      activeView = view;

      try {
        return action();
      } finally {
        activeView = undefined;
      }
    },
  };
};
