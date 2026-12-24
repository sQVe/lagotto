import { Effect, Queue, Schema, Stream } from 'effect';
import { Mount } from 'effect/ui';

/** Where a key moves the focus in a list. Before the first row it leaves the list. */
export const rowAfterKey = (key: string, row: number, count: number): number | undefined => {
  const rows: Record<string, number> = {
    ArrowUp: row - 1,
    ArrowDown: Math.min(count - 1, row + 1),
    Home: 0,
    End: count - 1,
  };

  return rows[key];
};

const walk = (list: HTMLElement, event: KeyboardEvent, send: (key: 'left' | 'closed') => void) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    send('closed');

    return;
  }

  const rows = Array.from<Element>(list.querySelectorAll('button'));
  const row = document.activeElement ? rows.indexOf(document.activeElement) : -1;
  const next = rowAfterKey(event.key, row, rows.length);
  const target = rows[next ?? -1];

  if (next === undefined) {
    return;
  }

  event.preventDefault();

  if (target instanceof HTMLElement) {
    target.focus();
  } else {
    send('left');
  }
};

/**
 * Lets the arrow keys go through the buttons of a list, which is one stop for Tab. Keeps the current
 * row in view. Sends `left` when the reader goes up from the first row, and `closed` on Escape.
 */
export const RowKeys = Mount.makeStream(
  'RowKeys',
  { args: { current: Schema.Int } },
  (list: HTMLElement, _, changes) =>
    Stream.callback<'left' | 'closed'>(
      Effect.fnUntraced(function* (queue) {
        const signal = yield* Effect.abortSignal;

        const send = (key: 'left' | 'closed') => {
          Queue.offerUnsafe(queue, key);
        };

        const press = (event: KeyboardEvent) => {
          walk(list, event, send);
        };

        const showCurrent = Effect.sync(() => {
          list.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
        });

        list.addEventListener('keydown', press, { signal });

        yield* Stream.runForEach(changes, () => showCurrent).pipe(Effect.forkScoped);
      }),
    ),
);
