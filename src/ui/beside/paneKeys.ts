import { Effect, Queue, Schema, Stream } from 'effect';
import { Mount } from 'effect/ui';

import { rowAfterKey } from '../../kit/keyboard/rowKeys.ts';
import { scrollKeys } from '../../kit/keyboard/scrollKeys.ts';
import type { Scrolled } from '../../kit/keyboard/scrollKeys.ts';
import { commands, undoLetter } from '../commands.ts';
import { isForField } from '../DiffView/spaceKey.ts';
import { ignoreTyping } from '../DiffView/strayTyping.ts';

type Pressed =
  | Scrolled
  | 'reviewComment'
  | 'closed'
  | 'back'
  | 'shown'
  | 'next'
  | 'previous'
  | 'whole'
  | 'named'
  | 'copied';

const keys: Readonly<Record<string, Pressed>> = {
  [commands.backInDiff.key]: 'back',
  [commands.nextChange.key]: 'next',
  [commands.previousChange.key]: 'previous',
  [commands.names.key]: 'named',
  [commands.copyPlace.key]: 'copied',
  // As in the menu of a file, which has no hotkey for it.
  f: 'whole',
};

/** The hotkeys of the whole review that also work from inside the area. */
const shared = new Set<string>([
  undoLetter.key,
  commands.load.key,
  commands.nextPlace.key,
  commands.besideMenu.key,
]);

/** A row of a list leads to a place in the diff, so the key that centers that place works there too. */
const isShared = (key: string, isInList: boolean) =>
  key === commands.center.key ? isInList : shared.has(key);

/** Those that also mean something with Shift. */
const sharedShifted = new Set<string>([commands.copyComments.key, commands.previousPlace.key]);

/** The lists that the area shows, and the rows in them. */
const lists = '.besideList, .matchList';
const rows = '.besideComment, .matchFile, .matchLine';

/** The keys that go through something, whatever that is. */
const going = new Set<string>([
  commands.nextChange.key,
  commands.previousChange.key,
  commands.start.key,
  'ArrowDown',
  'ArrowUp',
  'PageDown',
  'PageUp',
  'Home',
  'End',
]);

const isGoing = ({ altKey, ctrlKey, key, metaKey }: KeyboardEvent) => {
  const typed = key.length === 1 ? key.toLowerCase() : key;
  const isHalf = typed === commands.halfDown.key || typed === commands.halfUp.key;

  return !altKey && !metaKey && (ctrlKey ? isHalf : going.has(typed));
};

const isIn = (event: Event, selector: string) =>
  event.composedPath().some((item) => item instanceof Element && item.matches(selector));

/** The row half the height of the list away, or the last one that way. */
const rowHalfAway = (list: Element, buttons: readonly Element[], row: number, way: 1 | -1) => {
  const tops = buttons.map((button) => button.getBoundingClientRect().top);
  const goal = (tops[row] ?? 0) + (way * list.clientHeight) / 2;

  if (way > 0) {
    const last = tops.findLastIndex((top) => top <= goal);

    return Math.max(Math.min(row + 1, tops.length - 1), last);
  }

  const first = tops.findIndex((top) => top >= goal);

  return Math.min(Math.max(row - 1, 0), first);
};

const rowFor = (list: Element, buttons: readonly Element[], row: number, key: string) => {
  if (key === 'halfDown' || key === 'halfUp') {
    const way = key === 'halfDown' ? 1 : -1;

    return rowHalfAway(list, buttons, Math.max(0, row), way);
  }

  const moved = { j: 'ArrowDown', k: 'ArrowUp', start: 'Home', end: 'End' }[key] ?? key;

  return rowAfterKey(moved, row, buttons.length);
};

const walk = (list: Element, key: string) => {
  const buttons = Array.from(list.querySelectorAll<HTMLButtonElement>(rows));
  const active = document.activeElement;
  // The button to delete a comment stands beside the row itself.
  const own = active?.closest('.besideRow')?.querySelector('.besideComment') ?? active;
  const focused = own instanceof HTMLButtonElement ? buttons.indexOf(own) : -1;
  const current = buttons.findIndex((button) => button.matches('[aria-current]'));
  const row = focused === -1 ? current : focused;
  const next = rowFor(list, buttons, row, key);

  if (next === undefined) {
    return false;
  }

  // After a click beside the list, the page still hides where the keyboard is.
  delete document.documentElement.dataset['pointing'];
  buttons[Math.max(0, next)]?.focus();

  return true;
};

const isTaken = (event: KeyboardEvent) =>
  event.defaultPrevented || event.isComposing || isForField(event);

const isModified = (event: KeyboardEvent) => event.ctrlKey || event.metaKey || event.altKey;

const stop = (event: Event) => {
  event.preventDefault();
  event.stopPropagation();
};

const isLetter = (key: string) => key.toLowerCase() !== key.toUpperCase() && key.length === 1;

/** What a key means outside the list. The diff says itself when Escape is not for a selection. */
const meaningOf = (key: string, event: KeyboardEvent): Pressed | undefined => {
  if (key === commands.comment.key && isIn(event, '.beside[data-comments]')) {
    return 'reviewComment';
  }

  if (key === 'Escape') {
    return isIn(event, '.reviewPane') ? undefined : 'closed';
  }

  if (key === 'Enter') {
    const isRow = isIn(event, '.besideComment');
    // A button in the diff needs Enter itself.
    const isCode = isIn(event, '.diff') && !isIn(event, 'button');

    return isRow || isCode ? 'shown' : undefined;
  }

  return keys[key];
};

/** With Shift, a letter is another key, and few of those are about the area. */
const passShifted = (event: KeyboardEvent, typed: string) => {
  if (!sharedShifted.has(typed)) {
    event.stopPropagation();
  }
};

/** The list that the keys go through. A click beside its rows leaves the focus on the area itself. */
const listFor = (area: HTMLElement, event: Event) =>
  isIn(event, '.diff') ? null : area.querySelector(lists);

/** Whether the key was not for the area, because it has nothing to go through, or not yet. */
const passGoing = (area: HTMLElement, event: KeyboardEvent) => {
  if (!isGoing(event) || area.querySelector(`.diff, ${rows}`)) {
    return false;
  }

  if (area.matches('[data-loading]')) {
    stop(event);
  } else {
    // The key goes on to the diff, and the browser scrolls what has the focus.
    document.querySelector<HTMLElement>('.detail .diff')?.focus({ preventScroll: true });
  }

  return true;
};

const say = (pressed: Pressed, send: (pressed: Pressed) => void) => {
  if (pressed === 'reviewComment') {
    // From this press on, because the next letter can come before the app has handled it.
    ignoreTyping();
  }

  send(pressed);
};

const pressKey = (area: HTMLElement, event: KeyboardEvent, send: (pressed: Pressed) => void) => {
  const typed = event.key.toLowerCase();

  if (event.shiftKey && isLetter(typed)) {
    passShifted(event, typed);

    return;
  }

  const list = listFor(area, event);
  const key = isLetter(typed) ? typed : event.key;
  const hasWalked = list !== null && walk(list, key);
  const pressed = hasWalked ? undefined : meaningOf(key, event);

  if (hasWalked || pressed) {
    stop(event);
  } else if (isLetter(key) && !isShared(key, list !== null)) {
    // The other letters act on the diff, which the reader is not in.
    event.stopPropagation();
  }

  if (pressed) {
    say(pressed, send);
  }
};

export const press = (
  area: HTMLElement,
  event: KeyboardEvent,
  send: (pressed: Pressed) => void,
  readScroll: ReturnType<typeof scrollKeys> = scrollKeys(),
): void => {
  // Also a key that something else took ends what G started.
  const scrolled = readScroll(event);

  if (isTaken(event)) {
    return;
  }

  if (passGoing(area, event)) {
    return;
  }

  const list = listFor(area, event);

  if (scrolled !== undefined) {
    stop(event);

    const isMeant = scrolled !== 'waits' && scrolled !== 'mistaken';

    if (isMeant && !(list && walk(list, scrolled))) {
      send(scrolled);
    }

    return;
  }

  if (isModified(event)) {
    return;
  }

  pressKey(area, event, send);
};

/** Handles the keys inside the area, so that none acts on the diff unless nothing here can use it. */
export const PaneKeys = Mount.makeStream('PaneKeys', { args: {} }, (area: HTMLElement) =>
  Stream.callback<Pressed>(
    Effect.fnUntraced(function* (queue) {
      const signal = yield* Effect.abortSignal;

      const send = (pressed: Pressed) => {
        Queue.offerUnsafe(queue, pressed);
      };

      const readScroll = scrollKeys();

      const listen = (event: KeyboardEvent) => {
        press(area, event, send, readScroll);
      };

      area.addEventListener('keydown', listen, { signal });
    }),
  ),
);

const smallest = 260;

/** Lets the edge between the diff and the area be dragged. Sends the new share on release. */
export const DividePanes = Mount.makeStream(
  'DividePanes',
  { args: { share: Schema.Finite } },
  (handle: HTMLElement, first, changes) =>
    Stream.callback<number>(
      Effect.fnUntraced(function* (queue) {
        const signal = yield* Effect.abortSignal;
        const area = handle.parentElement;
        const container = area?.parentElement;

        if (!area || !container) {
          return;
        }

        let { share } = first;
        let isDragging = false;

        const show = (next: number) => {
          share = next;
          container.style.setProperty('--diff-share', next + 'fr');
        };

        const drag = (x: number) => {
          const start = area.previousElementSibling?.getBoundingClientRect().left ?? 0;
          const end = area.getBoundingClientRect().right;
          const most = Math.max(smallest, end - start - smallest);
          const width = Math.min(most, Math.max(smallest, x - start));

          show(width / Math.max(1, end - start - width));
        };

        show(share);

        const grab = (event: PointerEvent) => {
          if (event.button === 0) {
            isDragging = true;
            handle.setPointerCapture(event.pointerId);
          }
        };

        const move = (event: PointerEvent) => {
          if (isDragging) {
            drag(event.clientX);
          }
        };

        const release = () => {
          if (isDragging) {
            isDragging = false;
            Queue.offerUnsafe(queue, share);
          }
        };

        handle.addEventListener('pointerdown', grab, { signal });
        handle.addEventListener('pointermove', move, { signal });
        handle.addEventListener('lostpointercapture', release, { signal });

        const follow = (next: { readonly share: number }) =>
          Effect.sync(() => {
            show(next.share);
          });

        yield* Stream.runForEach(changes, follow).pipe(Effect.forkScoped);
      }),
    ),
);
