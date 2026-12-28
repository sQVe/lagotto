import { Effect, Queue, Schema, Stream } from 'effect';
import { Mount } from 'effect/ui';

import { pixels } from '../style/rowHeights.ts';

type PanelChange = { readonly width: number } | { readonly open: boolean };

const minimum = 180;
const largestShare = 0.6;
const step = 16;

export const limitWidth = (width: number, available: number): number => {
  const maximum = Math.max(minimum, Math.floor(available * largestShare));

  return Math.min(maximum, Math.max(minimum, Math.round(width)));
};

export const isDraggedShut = (width: number): boolean => width < minimum / 2;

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
  changed: (change: PanelChange) => void,
) => {
  const panel = handle.parentElement;
  const container = panel?.parentElement;

  if (!panel || !container) {
    return;
  }

  let chosen = saved;

  const chosenWidth = () => limitWidth(chosen ?? panel.offsetWidth, container.clientWidth);

  const describe = () => {
    handle.setAttribute('aria-valuemin', String(minimum));
    handle.setAttribute('aria-valuemax', String(limitWidth(Infinity, container.clientWidth)));
    handle.setAttribute('aria-valuenow', String(chosenWidth()));
  };

  const save = (width: number) => {
    chosen = width;
    describe();
    changed({ width });
  };

  const resize = (width: number) => {
    container.style.setProperty('--files-width', pixels(width));
  };

  if (saved !== undefined) {
    resize(saved);
  }

  const observer = new ResizeObserver(describe);

  observer.observe(panel);
  observer.observe(container);

  signal.addEventListener('abort', () => {
    observer.disconnect();
  });

  let grab:
    | { offset: number; start: number; width: number; property: string; shut: boolean }
    | undefined;

  handle.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button === 0) {
        const width = panel.offsetWidth;
        const property = container.style.getPropertyValue('--files-width');

        grab = { offset: event.clientX - width, start: width, width, property, shut: false };
        handle.setPointerCapture(event.pointerId);
      }
    },
    { signal },
  );

  handle.addEventListener(
    'pointermove',
    (event) => {
      if (grab) {
        const width = event.clientX - grab.offset;
        const shut = isDraggedShut(width);

        grab.width = limitWidth(width, container.clientWidth);
        resize(grab.width);

        if (shut !== grab.shut) {
          grab.shut = shut;
          changed({ open: !shut });
        }
      }
    },
    { signal },
  );

  handle.addEventListener(
    'lostpointercapture',
    () => {
      if (!grab) {
        return;
      }

      if (grab.shut || grab.width === grab.start) {
        container.style.setProperty('--files-width', grab.property);
      } else {
        save(grab.width);
      }

      grab = undefined;
    },
    { signal },
  );

  handle.addEventListener(
    'keydown',
    (event) => {
      // Beside another area, the panel can be narrower than the width that was chosen for it.
      const before = event.key === 'ArrowLeft' ? panel.offsetWidth : chosenWidth();
      const width = widthAfterKey(event.key, before);

      if (width === undefined) {
        return;
      }

      event.preventDefault();
      const limited = limitWidth(width, container.clientWidth);

      if (limited !== before) {
        resize(limited);
        save(limited);
      }
    },
    { signal },
  );
};

/**
 * Lets the edge between two panels be dragged or moved by keyboard. Sends each new width, and
 * whether the panel is open as a drag closes it and opens it again.
 */
export const ResizePanel = Mount.makeStream(
  'ResizePanel',
  { args: { width: Schema.optionalKey(Schema.Int) } },
  (handle: HTMLElement, { width }) =>
    Stream.callback<PanelChange>(
      Effect.fnUntraced(function* (queue) {
        const signal = yield* Effect.abortSignal;

        attach(handle, signal, width, (change) => {
          Queue.offerUnsafe(queue, change);
        });
      }),
    ),
);
