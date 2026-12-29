import { iconElement } from '../icons/iconElement.ts';
import { tip } from '../overlays/Tooltip.ts';

interface RowAction {
  readonly path: string;
  readonly name: string;
  readonly icon: string;
  readonly keys: readonly string[];
}

/** How far a hand moves that means to stay where it is. */
const steadyDistance = 4;

/** The mouse leaves the keyboard where it is, because nothing in the list is something to go to. */
export const keepFocus = (event: MouseEvent): void => {
  event.preventDefault();
};

/**
 * A button on the row under the pointer. The tree draws its rows and reuses them, so one button lies
 * over them all. The keyboard has a hotkey and the menu instead.
 */
export const rowButton = (
  node: HTMLElement,
  actionFor: (row: HTMLElement) => RowAction | undefined,
  press: (path: string) => void,
): { refresh: () => void; close: () => void } => {
  const button = document.createElement('button');
  let pointed: HTMLElement | undefined;
  let pointer: { readonly x: number; readonly y: number } | undefined;
  let drawn: RowAction | undefined;
  /** Where the button was pressed. Its file is gone from there, so another click would hit the next. */
  let spent: { readonly x: number; readonly y: number } | undefined;

  button.type = 'button';
  button.className = 'rowButton';
  button.tabIndex = -1;
  button.hidden = true;

  const hide = () => {
    pointed?.removeAttribute('data-pointed');
    pointed = undefined;
    drawn = undefined;
    button.hidden = true;
  };

  const show = (row: HTMLElement, action: RowAction) => {
    if (pointed !== row) {
      pointed?.removeAttribute('data-pointed');
      pointed = row;
      row.setAttribute('data-pointed', '');
    }

    if (drawn?.name !== action.name || drawn.icon !== action.icon) {
      button.replaceChildren(iconElement(action.icon));
      button.setAttribute('aria-label', action.name);

      for (const [name, value] of Object.entries(tip(action.name, undefined, action.keys))) {
        if (value === undefined) {
          button.removeAttribute(name);
        } else {
          button.setAttribute(name, value);
        }
      }
    }

    drawn = action;

    const place = row.getBoundingClientRect();
    const around = node.getBoundingClientRect();

    button.style.top = place.top - around.top + 'px';
    button.hidden = false;
  };

  const look = (path: readonly EventTarget[]) => {
    const row = path.find(
      (target) => target instanceof HTMLElement && target.dataset['itemPath'] !== undefined,
    );

    const action = row instanceof HTMLElement ? actionFor(row) : undefined;

    if (row instanceof HTMLElement && action) {
      show(row, action);
    } else {
      hide();
    }
  };

  let frame = 0;

  const rowUnder = (x: number, y: number) => {
    const wasHidden = button.hidden;

    // The button lies over the row that it is about.
    button.hidden = true;

    const row = node.firstElementChild?.shadowRoot
      ?.elementFromPoint(x, y)
      ?.closest('[data-item-path]');

    button.hidden = wasHidden;

    return row;
  };

  const lookAgain = () => {
    if (!pointer) {
      return;
    }

    const row = rowUnder(pointer.x, pointer.y);
    const path = row ? [row] : [];

    look(path);
  };

  /** The rows moved below the pointer. The tree draws them in the next frame. */
  const refresh = () => {
    if (spent) {
      return;
    }

    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(lookAgain);
  };

  const rearm = () => {
    spent = undefined;
    delete button.dataset['spent'];
  };

  const move = (event: PointerEvent) => {
    if (event.pointerType === 'touch') {
      return;
    }

    pointer = { x: event.clientX, y: event.clientY };

    if (spent) {
      if (Math.hypot(pointer.x - spent.x, pointer.y - spent.y) > steadyDistance) {
        rearm();
        lookAgain();
      }

      return;
    }

    const path = event.composedPath();

    if (!path.includes(button)) {
      look(path);
    }
  };

  const leave = () => {
    pointer = undefined;
    rearm();
    hide();
  };

  const click = (event: MouseEvent) => {
    event.stopPropagation();

    if (drawn && !spent) {
      spent = { x: event.clientX, y: event.clientY };
      button.dataset['spent'] = '';
      pointed?.removeAttribute('data-pointed');
      press(drawn.path);
    }
  };

  const wheel = (event: WheelEvent) => {
    // Another row comes below the pointer, so the button is about that one.
    rearm();

    // The wheel turns the list below it.
    node.firstElementChild?.shadowRoot
      ?.querySelector('[data-file-tree-virtualized-scroll]')
      ?.scrollBy(0, event.deltaY);
  };

  /** The row has the menu, also where the button lies over it. */
  const openMenu = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    rowUnder(event.clientX, event.clientY)?.dispatchEvent(new MouseEvent('contextmenu', event));
  };

  button.addEventListener('mousedown', keepFocus);
  button.addEventListener('click', click);
  button.addEventListener('contextmenu', openMenu);
  button.addEventListener('wheel', wheel, { passive: true });
  node.addEventListener('pointermove', move);
  node.addEventListener('pointerleave', leave);
  node.append(button);

  return {
    refresh,
    close: () => {
      cancelAnimationFrame(frame);
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerleave', leave);
      button.remove();
    },
  };
};
