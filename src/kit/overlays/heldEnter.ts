import { Effect, Stream } from 'effect';
import { Mount } from 'effect/ui';

/** Lets the page hear Enter once for each press, however long the reader holds the key. */
export const ignoreHeldEnter = (signal: AbortSignal): void => {
  // The page root captures keys before the field hears them, so this has to capture above the root.
  globalThis.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Enter' && event.repeat) {
        // A field that takes the focus while the menu fades would add a line at each repeat.
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    { signal, capture: true },
  );
};

/**
 * Makes each press of Enter pick one row. The kit picks at every repeat too, also in a list that the
 * same press just opened.
 */
export const IgnoreHeldEnter = Mount.makeStream(
  'IgnoreHeldEnter',
  { args: {} },
  (_list: HTMLElement) =>
    Stream.callback<never>(
      Effect.fnUntraced(function* () {
        ignoreHeldEnter(yield* Effect.abortSignal);
      }),
    ),
);
