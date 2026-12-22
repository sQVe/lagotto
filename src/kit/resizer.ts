import { Effect, Schema } from 'effect';
import { Component, Mount } from 'effect/ui';

import { pixels } from './rowHeights.ts';

const preference = 'lagotto.files-width.v1';
const minimum = 180;
const largestShare = 0.6;
const step = 16;

/** Reads a saved width. Anything but a plain number of pixels is ignored. */
export const parseWidth = (saved: string | null): number | undefined => {
  const width = saved !== null && /^\d{1,5}$/u.test(saved) ? Number(saved) : undefined;

  return width !== undefined && width >= minimum ? width : undefined;
};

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

// Storage can be blocked. The panel still resizes, but starts at its default width next time.
const readSaved = () => {
  try {
    return parseWidth(localStorage.getItem(preference));
  } catch {
    return undefined;
  }
};

const save = (width: number) => {
  try {
    localStorage.setItem(preference, String(width));
  } catch {
    return;
  }
};

const attach = (handle: HTMLElement, signal: AbortSignal) => {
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

  const saved = readSaved();

  if (saved !== undefined) {
    container.style.setProperty('--files-width', pixels(saved));
  }

  const observer = new ResizeObserver(describe);

  observer.observe(panel);
  observer.observe(container);

  signal.addEventListener('abort', () => {
    observer.disconnect();
  });

  let grab: number | undefined;
  let dragged = false;

  handle.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button === 0) {
        grab = event.clientX - panel.offsetWidth;
        dragged = false;
        handle.setPointerCapture(event.pointerId);
      }
    },
    { signal },
  );

  handle.addEventListener(
    'pointermove',
    (event) => {
      if (grab !== undefined) {
        dragged = true;
        resize(event.clientX - grab);
      }
    },
    { signal },
  );

  handle.addEventListener(
    'lostpointercapture',
    () => {
      grab = undefined;

      if (dragged) {
        save(panel.offsetWidth);
      }
    },
    { signal },
  );

  handle.addEventListener(
    'keydown',
    (event) => {
      const width = widthAfterKey(event.key, panel.offsetWidth);

      if (width !== undefined) {
        event.preventDefault();
        save(resize(width));
      }
    },
    { signal },
  );
};

/** Lets the edge between two panels be dragged or moved by keyboard. */
export const ResizePanel = Mount.make(
  'ResizePanel',
  { args: Schema.Struct({}) },
  (handle: HTMLElement) =>
    Effect.gen(function* () {
      const signal = yield* Effect.abortSignal;

      attach(handle, signal);

      return Component.noop;
    }),
);
