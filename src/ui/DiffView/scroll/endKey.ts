import { isForField } from '../spaceKey.ts';
import type { Scroller } from './scroller.ts';

interface Context {
  /** Holds the review, and the header at its top, which passes End on. */
  readonly root: HTMLElement;
  readonly signal: AbortSignal;
  readonly scroller: Pick<Scroller, 'maximum' | 'seek'>;
}

/** After any of these, the reader no longer waits for the end. A new width holds the line at the top. */
const otherInputs = ['keydown', 'pointerdown', 'wheel', 'resize'];

/** Whether the browser scrolls to the end for a key. With these other keys held it does not. */
const scrollsToEnd = (event: KeyboardEvent) => {
  const isModified = event.shiftKey || event.altKey || event.metaKey;

  return event.key === 'End' && !isModified && !isForField(event);
};

/**
 * Makes End go to the real end of the review. The last pages are only as high as guessed until they
 * are drawn, which moves the end away. Returns what goes on to the new end, and says whether it did.
 */
export const endKey = ({ root, signal, scroller: { maximum, seek } }: Context): (() => boolean) => {
  /** The end that the reader went to, until they do something else. */
  let end: number | undefined;

  const forget = () => {
    end = undefined;
  };

  for (const type of otherInputs) {
    globalThis.addEventListener(type, forget, { signal, capture: true, passive: true });
  }

  root.addEventListener(
    'keydown',
    (event) => {
      if (scrollsToEnd(event)) {
        end = maximum();
      }
    },
    { signal },
  );

  return () => {
    const hasMoved = end !== undefined && end !== maximum();

    if (hasMoved) {
      end = maximum();
      seek(end);
    }

    return hasMoved;
  };
};
