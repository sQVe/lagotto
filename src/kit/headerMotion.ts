import { headerHeight } from './reviewLayout.ts';

interface Motion {
  update: (extent: HTMLElement, index: number, remaining: number) => void;
  reset: () => void;
  rebase: () => void;
}

interface Crossing {
  current: number;
  displayed: number;
  index: number;
  fading: boolean;
  sameBar: boolean;
  delay: number;
  held: number | undefined;
}

const fastSpeed = 2.4;
const minimumSample = 8;
const maximumSample = 50;
const settle = 60;
const fade = 100;
const maxHold = 180;

export const handoffDelay = (distance: number, elapsed: number, reduced: boolean): number => {
  const duration = Math.max(minimumSample, Math.min(maximumSample, elapsed));

  return !reduced && Math.abs(distance) / duration >= fastSpeed ? settle : 0;
};

export const handoff = ({
  current,
  displayed,
  index,
  fading,
  sameBar,
  delay,
  held,
}: Crossing): 'keep' | 'hold' | 'fade' | 'sync' => {
  const pending = displayed !== index || sameBar;
  const expired = held !== undefined && held >= maxHold;

  if (current === index && pending) {
    return 'keep';
  }

  const interrupted = expired || fading;

  if (displayed < 0 || displayed === index || interrupted) {
    return 'sync';
  }

  if (delay === 0) {
    return held === undefined ? 'sync' : 'fade';
  }

  return 'hold';
};

export const pinHeader = (
  delay: number,
  pinned: boolean,
  remaining: number,
  transitioning = false,
): boolean => {
  const steady = pinned || transitioning;
  const stoppedInside = steady && remaining < headerHeight;

  return delay > 0 || stoppedInside;
};

const snapshot = (target: HTMLElement, source: HTMLElement) => {
  // The compositor can move beyond every mounted file before the next scroll event.
  const copy = source.cloneNode(true);

  if (copy instanceof HTMLElement) {
    copy.inert = true;
    copy.querySelector('[data-file]')?.removeAttribute('data-file');
    target.replaceChildren(copy);
  }
};

export const headerMotion = (
  node: HTMLElement,
  canvas: HTMLElement,
  signal: AbortSignal,
): Motion => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const layer = document.createElement('div');

  layer.className = 'headerBackdrop';
  layer.setAttribute('aria-hidden', 'true');
  layer.style.height = headerHeight + 'px';
  canvas.append(layer);

  const base = document.createElement('div');

  base.className = 'headerBase';
  base.setAttribute('aria-hidden', 'true');
  base.style.height = headerHeight + 'px';
  base.style.marginBottom = -headerHeight + 'px';

  let bar: HTMLElement | undefined;
  let previous: HTMLElement | undefined;
  let current = -1;
  let displayed = -1;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let animation: Animation | undefined;
  let started: number | undefined;
  let top = node.scrollTop;
  let time = performance.now();

  let pinned: HTMLElement | undefined;
  let inBoundary = false;

  const unpin = () => {
    pinned?.classList.remove('rapid');
    pinned = undefined;
    inBoundary = false;
  };

  const cancel = () => {
    globalThis.clearTimeout(timer);
    timer = undefined;
    animation?.cancel();
    animation = undefined;
    base.remove();
  };

  const sync = () => {
    cancel();
    started = undefined;
    layer.classList.remove('holding');

    if (!bar || previous === bar) {
      return;
    }

    snapshot(layer, bar);
    displayed = current;
    previous = bar;
  };

  const transition = () => {
    timer = undefined;

    if (bar) {
      snapshot(base, bar);
      layer.before(base);
    }

    animation = layer.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: fade,
      easing: 'ease-out',
      fill: 'forwards',
    });

    animation.onfinish = sync;
  };

  const rebase = () => {
    top = node.scrollTop;
  };

  const reset = () => {
    unpin();
    rebase();
    time = performance.now();
    current = -1;
    displayed = -1;
    bar = undefined;
    previous = undefined;
    sync();
  };

  const update = (extent: HTMLElement, index: number, remaining: number) => {
    const next = extent.firstElementChild;

    if (!(next instanceof HTMLElement)) {
      return;
    }

    const now = performance.now();
    const delay = handoffDelay(node.scrollTop - top, now - time, reduced.matches);

    if (node.scrollTop !== top) {
      const retain = pinned === extent && inBoundary;
      const transitioning = started !== undefined;

      unpin();

      if (pinHeader(delay, retain, remaining, transitioning)) {
        pinned = extent;
        inBoundary = remaining < headerHeight;
        extent.classList.add('rapid');
      }

      top = node.scrollTop;
      time = now;
    } else if (bar !== next) {
      // Remeasuring a page can change the active file without moving the scroll position.
      reset();
    }

    const held = started === undefined ? undefined : now - started;

    const action = handoff({
      current,
      displayed,
      index,
      fading: animation !== undefined,
      sameBar: previous === next,
      delay,
      held,
    });

    current = index;
    bar = next;

    if (action === 'keep') {
      return;
    }

    if (action === 'sync' || reduced.matches) {
      sync();

      return;
    }

    if (action === 'fade') {
      cancel();
      transition();

      return;
    }

    cancel();
    started ??= now;
    layer.classList.add('holding');
    timer = globalThis.setTimeout(transition, delay);
  };

  reduced.addEventListener('change', unpin, { signal });
  reduced.addEventListener('change', sync, { signal });
  node.addEventListener('pointerdown', sync, { signal, capture: true });

  node.addEventListener(
    'pointermove',
    (event) => {
      if (!(event.target instanceof Element) || !event.target.closest('.fileBar')) {
        return;
      }

      if (event.movementX !== 0 || event.movementY !== 0) {
        sync();
      }
    },
    { signal },
  );

  node.addEventListener('focusin', sync, { signal });
  signal.addEventListener('abort', unpin, { once: true });
  signal.addEventListener('abort', cancel, { once: true });

  return { update, reset, rebase };
};
