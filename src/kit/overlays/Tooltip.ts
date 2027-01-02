import { Effect, Queue, Schema, Stream } from 'effect';
import { Command, Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Tooltip as Popup } from 'effect/ui/kit';

import { keyHints } from '../keyboard/keyHints.ts';

type TipAttributes = Readonly<
  Record<'data-tip' | 'data-tip-detail' | 'data-tip-keys', string | undefined>
>;

interface Point {
  readonly x: number;
  readonly y: number;
}

const Tip = Schema.Struct({
  name: Schema.String,
  detail: Schema.optionalKey(Schema.String),
  keys: Schema.Array(Schema.String),
  anchor: Schema.Struct({
    x: Schema.Finite,
    y: Schema.Finite,
    width: Schema.Finite,
    height: Schema.Finite,
  }),
  side: Schema.Literals(['bottom', 'right']),
});

type Tip = typeof Tip.Type;

/** What the tooltip says about an element: its name, at most one line about its state, its hotkey. */
export const tip = (name: string, detail?: string, keys?: readonly string[]): TipAttributes => ({
  'data-tip': name,
  'data-tip-detail': detail,
  'data-tip-keys': keys?.join(' '),
});

export const setTip = (
  element: HTMLElement,
  name: string,
  detail?: string,
  keys?: readonly string[],
): void => {
  element.dataset.tip = name;

  if (detail === undefined) {
    delete element.dataset.tipDetail;
  } else {
    element.dataset.tipDetail = detail;
  }

  if (keys !== undefined) {
    element.dataset.tipKeys = keys.join(' ');
  }
};

export const TooltipMessage = UiSchema.TaggedEnum({
  PointedAt: { tip: Schema.NullOr(Tip) },
  /** The pointer moved, but not off the element. */
  MovedWithin: {},
  FocusedByKey: { tip: Tip },
  /** The element now says something else. */
  Reworded: { tip: Schema.NullOr(Tip) },
  Dismissed: {},
  CompletedRest: {},
});

const restTime = '700 millis';

export const WaitForRest = Command.make('WaitForRest', { args: {}, mode: 'switch' }, () =>
  Effect.as(Effect.sleep(restTime), TooltipMessage.CompletedRest()),
);

const moves = new Set(['Tab', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);

const opensMenu = (element: HTMLElement) =>
  element.hasAttribute('aria-haspopup') && element.getAttribute('aria-expanded') === 'true';

/** An icon can have a tooltip of its own. */
const isDrawn = (item: EventTarget | undefined): item is HTMLElement | SVGElement =>
  item instanceof HTMLElement || item instanceof SVGElement;

const holder = (event: Event) => {
  const element = event
    .composedPath()
    .find((item) => isDrawn(item) && item.dataset['tip'] !== undefined);

  return element instanceof HTMLElement && opensMenu(element) ? undefined : element;
};

const movesCaret = (event: KeyboardEvent) =>
  event.key !== 'Tab' && event.target instanceof HTMLInputElement;

const isCutOff = (element: HTMLElement) =>
  [element, ...element.querySelectorAll('*')].some(
    ({ scrollWidth, clientWidth }) => scrollWidth > clientWidth,
  );

/** Whether the element shows all of these words. It can draw the parts of a path in another order. */
const shows = (element: HTMLElement, words: string) => {
  const parts = element.innerText.split('\n').filter((part) => part !== '');
  const longestFirst = parts.toSorted((a, b) => b.length - a.length);
  const rest = longestFirst.reduce((left, part) => left.replace(part, () => '\n'), words);

  // Only what joins two parts can be missing. A slash at either end says something.
  return /^(?:\n(?:[\n /]*\n)?)?$/.test(rest);
};

/** Whether the tip stands at the pointer, because the element is too large to stand below. */
const isAtPointer = (element: HTMLElement | SVGElement) => element.dataset['tipAt'] === 'pointer';

const onlyRepeats = (element: HTMLElement | SVGElement) => {
  const { tip: name = '', tipDetail: detail = '', tipKeys } = element.dataset;

  // Reading all text of a large element at each move would be slow.
  if (!(element instanceof HTMLElement) || tipKeys !== undefined || isAtPointer(element)) {
    return false;
  }

  return shows(element, name) && shows(element, detail) && !isCutOff(element);
};

// Clears the arrow of the pointer.
const pointerHeight = 16;

const read = (element: EventTarget | undefined, pointer?: Point): Tip | null => {
  if (!isDrawn(element) || onlyRepeats(element)) {
    return null;
  }

  const { x, y, width, height } = element.getBoundingClientRect();
  const { tip: name = '', tipDetail: detail, tipKeys, tipSide } = element.dataset;

  return {
    name,
    ...(detail === undefined ? {} : { detail }),
    keys: tipKeys?.split(' ') ?? [],
    anchor:
      pointer && isAtPointer(element)
        ? { ...pointer, width: 0, height: pointerHeight }
        : { x, y, width, height },
    side: tipSide === 'right' ? 'right' : 'bottom',
  };
};

// A document only hears of moves between two elements of one shadow root through events that do not
// name both, which rules out `mouseover` and `focusin`.
export const watchTips = (
  send: (message: typeof TooltipMessage.Type) => void,
  signal: AbortSignal,
): void => {
  const options = { signal, capture: true, passive: true };
  let pointed: EventTarget | undefined;
  let pointer: Point | undefined;
  let focused: EventTarget | undefined;

  let spoken: EventTarget | undefined;

  const reworded = new MutationObserver(() => {
    const isShown = isDrawn(spoken) && 'tip' in spoken.dataset && spoken.checkVisibility();
    const now = isShown ? read(spoken, pointer) : null;

    send(TooltipMessage.Reworded({ tip: now }));
  });

  const speakFor = (element: EventTarget | undefined) => {
    spoken = element;
    reworded.disconnect();

    if (isDrawn(element)) {
      reworded.observe(element, { attributeFilter: ['data-tip', 'data-tip-detail'] });
    }
  };

  const point = (element: EventTarget | undefined) => {
    if (element !== pointed) {
      pointed = element;
      speakFor(element);
      send(TooltipMessage.PointedAt({ tip: read(element, pointer) }));
    }
  };

  const dismiss = () => {
    send(TooltipMessage.Dismissed());
  };

  const restart = () => {
    pointed = undefined;
    dismiss();
  };

  signal.addEventListener('abort', () => {
    reworded.disconnect();
  });

  document.addEventListener(
    'mousemove',
    (event) => {
      if (event.buttons !== 0) {
        return;
      }

      const element = holder(event);
      // The browser also sends moves when the page changes under a still pointer.
      const hasMoved = event.movementX !== 0 || event.movementY !== 0;

      pointer = { x: event.clientX, y: event.clientY };

      if (isDrawn(element) && element === pointed && hasMoved) {
        const next = isAtPointer(element)
          ? TooltipMessage.PointedAt({ tip: read(element, pointer) })
          : TooltipMessage.MovedWithin();

        send(next);
      }

      point(element);
    },
    options,
  );

  // Heard without a move when the diff puts something else under a resting pointer.
  document.addEventListener(
    'mouseover',
    (event) => {
      if (pointed && holder(event) !== pointed) {
        restart();
      }
    },
    options,
  );

  document.documentElement.addEventListener(
    'mouseleave',
    () => {
      point(undefined);
    },
    { signal },
  );

  document.addEventListener(
    'keyup',
    (event) => {
      // Shift can be released before Tab, when focus has already moved.
      if (event.key === 'Shift') {
        return;
      }

      const element = holder(event);
      const found = element === focused ? null : read(element);

      focused = element;

      if (found && moves.has(event.key) && !movesCaret(event)) {
        speakFor(element);
        send(TooltipMessage.FocusedByKey({ tip: found }));
      }
    },
    options,
  );

  document.addEventListener('pointerdown', dismiss, options);

  document.addEventListener(
    'keydown',
    (event) => {
      // A held key can move the focus more than once.
      if (!event.repeat) {
        focused = holder(event);
      }

      restart();
    },
    options,
  );

  // The tree scrolls in its shadow root, and only `wheel` is heard outside it.
  document.addEventListener('wheel', restart, options);
  window.addEventListener('blur', restart, { signal });
  // What was cut off may fit now, or the other way around.
  window.addEventListener('resize', restart, { signal });
};

const WatchTips = Mount.makeStream('WatchTips', { args: {} }, (_node: HTMLElement) =>
  Stream.callback<typeof TooltipMessage.Type>(
    Effect.fnUntraced(function* (queue) {
      const signal = yield* Effect.abortSignal;

      watchTips((message) => {
        Queue.offerUnsafe(queue, message);
      }, signal);
    }),
  ),
);

/** The window's one tooltip. It speaks for whatever element carries a `tip`. */
export const Tooltip = Html.component({
  name: 'Tooltip',
  props: Schema.Struct({}),
  model: Schema.Struct({
    waiting: Schema.NullOr(Tip),
    shown: Schema.NullOr(Tip),
  }),
  message: TooltipMessage,
}).make({
  init: () => ({ waiting: null, shown: null }),
  update: {
    PointedAt: (context, { tip: next }) => {
      const hidden = context.set({ waiting: next, shown: null });

      return next ? hidden.run(WaitForRest.make({})) : hidden.run(Command.interrupt(WaitForRest));
    },
    MovedWithin: (context) =>
      context.model.waiting ? context.run(WaitForRest.make({})) : context.model,
    FocusedByKey: (context, { tip: next }) =>
      context.set({ waiting: next, shown: null }).run(WaitForRest.make({})),
    Reworded: ({ model }, { tip: next }) => ({
      waiting: model.waiting && next,
      shown: model.shown && next,
    }),
    Dismissed: (context) =>
      context.set({ waiting: null, shown: null }).run(Command.interrupt(WaitForRest)),
    CompletedRest: ({ model }) => (model.waiting ? { waiting: null, shown: model.waiting } : model),
  },
  view: (h, { shown }) =>
    Popup(h, {
      props: {
        open: shown !== null,
        side: shown?.side ?? 'bottom',
        align: 'start',
        sideOffset: 4,
        collisionAvoidance: { align: 'shift' },
        disableHoverablePopup: true,
        ...(shown ? { anchor: shown.anchor } : {}),
      },
      onEmit: {
        RequestedOpen: () => undefined,
        RequestedClose: () => TooltipMessage.Dismissed(),
      },
      view: (parts) => {
        const detail =
          shown?.detail === undefined ? null : h.div.class('tooltipDetail').children(shown.detail);

        const hint = shown && shown.keys.length > 0 ? keyHints(h, shown.keys) : null;

        const popup = parts
          .popup(h.div)
          .class('tooltip')
          .attr('aria-hidden', 'true')
          .children(h.div.class('tooltipName').children(shown?.name ?? '', hint), detail);

        return h.div
          .onMount(WatchTips({}))
          .children(parts.positioner(h.div).class('tooltipPlace').children(popup));
      },
    }),
});
