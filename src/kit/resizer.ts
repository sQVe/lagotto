import { Effect, Queue, Schema, Stream } from 'effect';
import { Mount } from 'effect/ui';

import { pixels } from './rowHeights.ts';

const minimum = 180;
const largestShare = 0.6;
const step = 16;

export const limitWidth = (width: number, available: number): number => {
  const maximum = Math.max(minimum, Math.floor(available * largestShare));

  return Math.min(maximum, Math.max(minimum, Math.round(width)));
};

/** Where a key moves the edge, or undefined when the key does nothing. */
export const widthAfterKey = (key: string, width: number): number | undefined => {
  const widths: Record<string, number> = {
    ArrowLeft: width - step,
    ArrowRight: width + step,
    Home: minimum,
    End: Number.MAX_SAFE_INTEGER,
  };

  return widths[key];
};

const attach = (
  handle: HTMLElement,
  signal: AbortSignal,
  saved: number | undefined,
  resized: (width: number) => void,
) => {
  const panel = handle.parentElement;
  const container = panel?.parentElement;

  if (!panel || !container) {
    return;
  }

  const describe = () => {
    handle.setAttribute('aria-valuemin', String(minimum));
    handle.setAttribute('aria-valuemax', String(limitWidth(Infinity, container.clientWidth)));
    handle.setAttribute('aria-valuenow', String(panel.offsetWidth));
  };

  const resize = (width: number) => {
    const limited = limitWidth(width, container.clientWidth);

    container.style.setProperty('--files-width', pixels(limited));

    return limited;
  };

  if (saved !== undefined) {
    container.style.setProperty('--files-width', pixels(saved));
  }

  const observer = new ResizeObserver(describe);

  observer.observe(panel);
  observer.observe(container);

  signal.addEventListener('abort', () => {
    observer.disconnect();
  });

  let grab: { offset: number; width: number } | undefined;

  handle.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button === 0) {
        grab = { offset: event.clientX - panel.offsetWidth, width: panel.offsetWidth };
        handle.setPointerCapture(event.pointerId);
      }
    },
    { signal },
  );

  handle.addEventListener(
    'pointermove',
    (event) => {
      if (grab) {
        resize(event.clientX - grab.offset);
      }
    },
    { signal },
  );

  handle.addEventListener(
    'lostpointercapture',
    () => {
      if (grab && grab.width !== panel.offsetWidth) {
        resized(panel.offsetWidth);
      }

      grab = undefined;
    },
    { signal },
  );

  handle.addEventListener(
    'keydown',
    (event) => {
      const before = panel.offsetWidth;
      const width = widthAfterKey(event.key, before);

      if (width === undefined) {
        return;
      }

      event.preventDefault();
      const limited = resize(width);

      if (limited !== before) {
        resized(limited);
      }
    },
    { signal },
  );
};

/** Lets the edge between two panels be dragged or moved by keyboard, and sends each new width. */
export const ResizePanel = Mount.makeStream(
  'ResizePanel',
  { args: { width: Schema.optionalKey(Schema.Int) } },
  (handle: HTMLElement, { width }) =>
    Stream.callback<number>(
      Effect.fnUntraced(function* (queue) {
        const signal = yield* Effect.abortSignal;

        attach(handle, signal, width, (next) => {
          Queue.offerUnsafe(queue, next);
        });
      }),
    ),
);
