import { Effect, Stream } from 'effect';
import { Mount } from 'effect/ui';

interface Point {
  readonly screenX: number;
  readonly screenY: number;
}

interface PointerRest {
  /** The reader pressed a key, so the pointer rests until it is used again. */
  readonly press: () => void;
  readonly turnWheel: () => void;
  /** Whether a row went under the pointer, instead of the pointer going to the row. */
  readonly holds: (point: Point) => boolean;
  /** Whether this move ends the rest. */
  readonly wakes: (point: Point) => boolean;
}

/** Tells a pointer that the reader moves from one that has things moving under it. */
export const pointerRest = (): PointerRest => {
  let isResting = true;
  let last: Point | undefined;

  return {
    press(): void {
      isResting = true;
    },
    turnWheel(): void {
      isResting = false;
    },
    holds(point): boolean {
      last ??= point;

      return isResting;
    },
    wakes(point): boolean {
      const from = last ?? point;
      const hasMoved = from.screenX !== point.screenX || from.screenY !== point.screenY;
      const wakes = isResting && hasMoved;

      last = point;
      isResting &&= !hasMoved;

      return wakes;
    },
  };
};

/** Leaves the marked row of a list or menu to the keys while the pointer lies still over it. */
export const watchPointer = (list: HTMLElement, signal: AbortSignal): void => {
  const page = list.ownerDocument;
  const options = { signal, capture: true, passive: true };
  const rest = pointerRest();

  const rowAt = (target: EventTarget | null) => {
    const row = target instanceof Element ? target.closest('[role=option], [role=menuitem]') : null;

    return row && list.contains(row) ? row : undefined;
  };

  page.addEventListener('keydown', rest.press, options);
  page.addEventListener('wheel', rest.turnWheel, options);

  // The page root hears this before the list does, so only the document can hold it back.
  page.addEventListener(
    'pointerenter',
    (event) => {
      if (rowAt(event.target) && rest.holds(event)) {
        event.stopImmediatePropagation();
      }
    },
    options,
  );

  page.addEventListener(
    'pointermove',
    (event) => {
      if (rest.wakes(event)) {
        const { pointerType } = event;

        rowAt(event.target)?.dispatchEvent(new PointerEvent('pointerenter', { pointerType }));
      }
    },
    options,
  );
};

export const RestPointer = Mount.makeStream('RestPointer', { args: {} }, (list: HTMLElement) =>
  Stream.callback<never>(
    Effect.fnUntraced(function* () {
      watchPointer(list, yield* Effect.abortSignal);
    }),
  ),
);
