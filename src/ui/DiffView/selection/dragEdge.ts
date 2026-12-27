import { rowHeights } from '../../../kit/style/rowHeights.ts';
import type { Pointed } from './codeRange.ts';

interface Pane {
  readonly top: number;
  readonly bottom: number;
}

/** Where the button went down. */
interface Start {
  readonly y: number;
  /** The column of what was pressed. The pointer can go on over another one, or outside the pane. */
  readonly column: { readonly left: number; readonly right: number } | undefined;
}

interface Context {
  readonly node: HTMLElement;
  readonly signal: AbortSignal;
  /** Where the drag started, while there is one. */
  readonly from: () => Start | undefined;
  /** Whether the selection cannot leave its document, so that scrolling past it is of no use. */
  readonly isBound: () => boolean;
  /** Stretches the selection to a point, and says whether there was something to select. */
  readonly extend: (pointed: Pointed) => boolean;
}

/** How far inside the pane a drag starts to scroll it. */
const edge = 24;
/** In a low pane, some of the code between the edges has to hold still. */
const edgeShare = 0.25;
/** How far a drag that starts at an edge goes on before it scrolls. */
const slack = 8;
/** A maximized window has no room for the pointer below the pane, only for the last pixel in it. */
const least = 2;
/** How far inside the pane the selection ends, where a line is. */
const inside = 4;
/** In pixels per millisecond, with the pointer right at the edge. */
const speedAtEdge = 0.72;
/** How many times faster it gets further out. */
const fastest = 3;
/** Past the line between two columns. */
const border = 2;
const longestFrame = 50;

/** How fast the diff scrolls for a drag from one height to another, up when it is negative. */
export const dragSpeed = ({ top, bottom }: Pane, from: number, y: number): number => {
  const reach = Math.max(1, Math.min(edge, (bottom - top) * edgeShare));
  const upper = Math.min(from, Math.max(top + least, Math.min(top + reach, from - slack)));
  const lower = Math.max(from, Math.min(bottom - least, Math.max(bottom - reach, from + slack)));
  const past = Math.max(0, y - lower) - Math.max(0, upper - y);

  return Math.sign(past) * Math.min(fastest, Math.abs(past) / reach) * speedAtEdge;
};

/** What is at a point of the window, as an event there would tell it. */
const pointAt = (clientX: number, clientY: number): Pointed => {
  const target = document.elementFromPoint(clientX, clientY);
  const path: EventTarget[] = [];
  let inner = target;

  while (inner?.shadowRoot) {
    const next = inner.shadowRoot.elementFromPoint(clientX, clientY);

    if (!next || next === inner) {
      break;
    }

    inner = next;
  }

  for (let part: Node | null = inner; part;) {
    path.push(part);
    part = part instanceof ShadowRoot ? part.host : part.parentNode;
  }

  return { clientX, clientY, target, composedPath: () => path };
};

/** Scrolls the diff while the reader holds a selection at its top or bottom, or outside it. */
export const scrollAtEdge = ({ node, signal, from, isBound, extend }: Context): void => {
  let point = { x: 0, y: 0 };
  let frame: number | undefined;
  let last = 0;
  /** What is left of a pixel, because the browser scrolls whole ones. */
  let rest = 0;

  const speedNow = () => {
    const start = from();

    return start === undefined ? 0 : dragSpeed(node.getBoundingClientRect(), start.y, point.y);
  };

  /** Stretches to what is closest to the edge, past what holds no text, such as a header. */
  const extendToEdge = (direction: number) => {
    const { left, top, bottom } = node.getBoundingClientRect();
    const column = from()?.column;
    const start = Math.max(left, column?.left ?? left);
    const end = Math.min(left + node.clientWidth, column?.right ?? Infinity);
    const x = Math.max(start + border, Math.min(end - border, point.x));
    const first = direction > 0 ? bottom - inside : top + inside;

    for (let y = first; y > top && y < bottom; y -= direction * rowHeights.line) {
      if (extend(pointAt(x, y))) {
        return true;
      }
    }

    return false;
  };

  const step = (time: number) => {
    const speed = signal.aborted ? 0 : speedNow();

    frame = undefined;

    const isPast = speed !== 0 && isBound() && !extendToEdge(Math.sign(speed));

    if (speed === 0 || isPast) {
      return;
    }

    rest += speed * Math.min(longestFrame, time - last);
    const whole = Math.trunc(rest);

    rest -= whole;
    last = time;

    if (whole !== 0) {
      node.scrollBy(0, whole);
      extendToEdge(Math.sign(speed));
    }

    frame = requestAnimationFrame(step);
  };

  globalThis.addEventListener(
    'pointermove',
    ({ clientX: x, clientY: y }) => {
      if (from() === undefined) {
        return;
      }

      point = { x, y };

      if (frame === undefined && speedNow() !== 0) {
        rest = 0;
        last = performance.now();
        frame = requestAnimationFrame(step);
      }
    },
    { signal },
  );
};
