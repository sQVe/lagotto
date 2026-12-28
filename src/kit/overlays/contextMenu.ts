import { Effect, Queue, Schema, Stream } from 'effect';
import type { View } from 'effect/ui';
import { Mount } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { Menu } from 'effect/ui/kit';

import { holdKeys } from '../keyboard/holdKeys.ts';
import { keyHints } from '../keyboard/keyHints.ts';
import { namedMenuGroup } from './menuGroup.ts';
import { typeLetters } from './menuTyping.ts';
import { watchPointer } from './restingPointer.ts';

export type MenuAttributes = Readonly<Record<'data-menu', string>> &
  Readonly<Partial<Record<'data-menu-index' | 'data-menu-path', string>>>;

interface Action {
  readonly value: string;
  readonly label: string;
  readonly keys?: readonly string[];
  readonly disabled?: boolean;
  /** Shown instead of the label, when the name of the group says the rest. */
  readonly short?: string;
}

/** Actions with some space around them. */
export interface ActionGroup {
  /** Shown beside the first action. Either all groups of a menu have a name, or none. */
  readonly name?: string;
  readonly actions: readonly Action[];
}

interface ContextMenu<M> {
  readonly activate?: boolean | undefined;
  readonly label: string;
  readonly menu: OpenedMenu | null;
  readonly groups: readonly ActionGroup[];
  readonly opened: (menu: OpenedMenu) => M;
  readonly closed: M;
  readonly picked: (value: string) => M;
}

const MenuKind = Schema.Literals([
  'gap',
  'file',
  'foundFile',
  'folder',
  'heading',
  'selection',
  'aside',
  'branch',
  'project',
]);

type MenuKind = typeof MenuKind.Type;

/**
 * For files, index identifies the file. For selections, 0 means no changed lines,
 * 1 means some are unviewed and 2 means all are viewed.
 */
export const menuFor = (kind: MenuKind, index = 0): MenuAttributes => ({
  'data-menu': kind,
  'data-menu-index': String(index),
});

/** The menu of a folder, which has a path instead. It ends in a slash. */
export const menuForFolder = (path: string): MenuAttributes => ({
  'data-menu': 'folder',
  'data-menu-path': path,
});

/** The menu of a heading in the file list, with its path there. It ends in a slash. */
export const menuForHeading = (path: string): MenuAttributes => ({
  'data-menu': 'heading',
  'data-menu-path': path,
});

/** The menu of a project, with the folder that stands for it. */
export const menuForProject = (folder: string): MenuAttributes => ({
  'data-menu': 'project',
  'data-menu-path': folder,
});

const localActions = new WeakMap<Pick<HTMLElement, 'dataset'>, () => void>();

export const setMenu = (
  element: Pick<HTMLElement, 'dataset'>,
  kind: MenuKind,
  index = 0,
  activate?: () => void,
): void => {
  if (activate) {
    localActions.set(element, activate);
  } else {
    localActions.delete(element);
  }

  element.dataset.menu = kind;
  element.dataset.menuIndex = String(index);
};

export const OpenedMenu = Schema.Struct({
  kind: MenuKind,
  index: Schema.Int,
  /** The path of a folder or a heading, or the folder of a project. */
  path: Schema.optionalKey(Schema.String),
  /** Whether it is about what shows beside the diff. */
  aside: Schema.optionalKey(Schema.Literal(true)),
  byKey: Schema.Boolean,
  anchor: Schema.Struct({
    x: Schema.Finite,
    y: Schema.Finite,
    width: Schema.Finite,
    height: Schema.Finite,
  }),
});

type OpenedMenu = typeof OpenedMenu.Type;

const isKind = Schema.is(MenuKind);

const isAboutSelection = (kind: string | undefined) => kind === 'selection' || kind === 'aside';

const holder = (event: Event) =>
  event
    .composedPath()
    .find((item): item is HTMLElement => item instanceof HTMLElement && isKind(item.dataset.menu));

/** What has the focus, also in a shadow root. */
export const focusedElement = (): HTMLElement | undefined => {
  let focused = document.activeElement;

  while (focused?.shadowRoot?.activeElement) {
    focused = focused.shadowRoot.activeElement;
  }

  return focused instanceof HTMLElement ? focused : undefined;
};

/** The parts of the selection that are drawn. */
const selectedRanges = () =>
  ['review', 'prose']
    .flatMap((name) => Array.from(CSS.highlights.get(name) ?? []))
    .filter((range) => range instanceof Range);

const rowOf = ({ commonAncestorContainer: node }: Range) =>
  node instanceof Element ? node : node.parentElement;

// A selected line is painted in its full height, but its boxes only reach around the letters.
const contains = (
  { left, right, top, bottom, height }: DOMRect,
  { x, y }: Pick<OpenedMenu['anchor'], 'x' | 'y'>,
  lineHeight: number,
) => {
  const gap = Math.max(0, lineHeight - height) / 2;
  const across = x >= left && x <= right;
  const down = y >= top - gap && y <= bottom + gap;

  return across && down;
};

/** Whether the pointer is on what is selected. */
export const isOnSelection = (event: MouseEvent): boolean => {
  // The text of a long line reaches under what covers it, so its row has to be under the pointer.
  const path = event.composedPath();
  const point = { x: event.clientX, y: event.clientY };

  // Whole lines are selected with their numbers.
  if (path.some((item) => item instanceof Element && item.hasAttribute('data-selected'))) {
    return true;
  }

  return selectedRanges().some((range) => {
    const row = rowOf(range);

    if (!row || !path.includes(row)) {
      return false;
    }

    const lineHeight = Number.parseFloat(getComputedStyle(row).lineHeight);

    return Array.from(range.getClientRects()).some((box) => contains(box, point, lineHeight));
  });
};

/** Where a menu opened from the keyboard goes: at the selection if it is in view, or the element. */
const keyAnchor = (element: HTMLElement) => {
  const whole = element.getBoundingClientRect();

  if (!isAboutSelection(element.dataset.menu)) {
    return whole;
  }

  const lines = Array.from(element.querySelectorAll('diffs-container')).flatMap(({ shadowRoot }) =>
    Array.from(shadowRoot?.querySelectorAll('[data-line][data-selected]') ?? []),
  );

  const blocks = element.querySelectorAll('.documentRow[data-selected]');

  const own = selectedRanges().filter(({ startContainer }) => {
    const root = startContainer.getRootNode();
    const holding = root instanceof ShadowRoot ? root.host : startContainer;

    return element.contains(holding);
  });

  const visible = [...lines, ...blocks, ...own]
    .map((range) => range.getBoundingClientRect())
    .findLast(({ top, bottom, left, right }) => {
      const down = top >= whole.top && bottom <= whole.bottom;
      const across = right > whole.left && left < whole.right;

      return down && across;
    });

  if (!visible) {
    return { x: whole.x, y: whole.y, width: 0, height: 0 };
  }

  const x = Math.max(visible.x, whole.x);

  return { x, y: visible.y, width: visible.right - x, height: visible.height };
};

const inMenu = (event: Event) =>
  event.composedPath().some((item) => item instanceof Element && item.role === 'menu');

/** The row that has the focus in an open menu. */
const focusedRow = () => {
  const focused = focusedElement();

  return focused?.closest('[role="menu"]') ? focused : undefined;
};

/** Opens the menu of an element, as the menu key does while the focus is in it. */
export const openMenuOf = (element: HTMLElement): void => {
  holdKeys(focusedRow);

  element.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true, composed: true }),
  );
};

const isInTextField = (event: Event) => {
  const [target] = event.composedPath();

  if (!(target instanceof HTMLElement)) {
    return false;
  }

  return target.isContentEditable || target.matches('input, textarea');
};

const elementAt = ({ clientX, clientY }: MouseEvent) => {
  let element = document.elementFromPoint(clientX, clientY);
  let inner = element?.shadowRoot?.elementFromPoint(clientX, clientY);

  while (inner && inner !== element) {
    element = inner;
    inner = element.shadowRoot?.elementFromPoint(clientX, clientY);
  }

  return element;
};

const readSubject = (element: HTMLElement) => ({
  index: Number(element.dataset.menuIndex ?? 0),
  ...(element.dataset.menuPath === undefined ? {} : { path: element.dataset.menuPath }),
  ...(element.closest('[data-aside]') && { aside: true as const }),
});

export const watch = (
  send: (menu: OpenedMenu | null) => void,
  signal: AbortSignal,
): ((next: boolean, activate?: boolean) => void) => {
  // Follows the menu on screen, which a quick second right-click can come before.
  let shown = false;
  let elsewhere: MouseEvent | undefined;
  let owner: HTMLElement | undefined;
  let focused: HTMLElement | undefined;
  let around: HTMLElement | undefined;

  const open = (event: KeyboardEvent | MouseEvent) => {
    const element = holder(event);
    const kind = element?.dataset.menu;

    if (!element || !isKind(kind)) {
      return;
    }

    const isMouse = event instanceof MouseEvent;

    if (isAboutSelection(kind) && isMouse && !isOnSelection(event)) {
      return;
    }

    event.preventDefault();
    delete owner?.dataset.menuOpen;
    owner = element;
    focused = focusedElement();

    // A header can be beside the area that scrolls, not only in it.
    around =
      focused
        ?.closest(':has(> [tabindex="0"])')
        ?.querySelector<HTMLElement>(':scope > [tabindex="0"]') ?? undefined;

    owner.dataset.menuOpen = '';

    const { x, y, width, height } = isMouse
      ? { x: event.clientX, y: event.clientY, width: 0, height: 0 }
      : keyAnchor(element);

    send({
      kind,
      ...readSubject(element),
      byKey: !isMouse,
      anchor: { x, y, width, height },
    });
  };

  document.addEventListener(
    'contextmenu',
    (event) => {
      if (shown) {
        event.preventDefault();

        if (!inMenu(event)) {
          elsewhere = event;
          send(null);
        }

        return;
      }

      open(event);
    },
    { signal },
  );

  document.addEventListener(
    'keydown',
    (event) => {
      const shifted = event.shiftKey && event.key === 'F10';
      const asks = shifted || event.key === 'ContextMenu';

      // A text field has the system's own menu, also while code around it is selected.
      if (asks && !isInTextField(event)) {
        open(event);
      }
    },
    { signal },
  );

  const show = (next: boolean, activate = false) => {
    shown = next;

    if (shown) {
      return;
    }

    delete owner?.dataset.menuOpen;

    // An action can take away what had the focus, such as a file header that moves off screen.
    const target = focused?.isConnected === true ? focused : around;

    target?.focus({ preventScroll: true });

    if (activate && owner?.isConnected === true) {
      localActions.get(owner)?.();
    }

    owner = undefined;
    focused = undefined;
    around = undefined;

    const missed = elsewhere;

    elsewhere = undefined;

    if (missed) {
      // The page behind an open menu is inert, so what is under the pointer is known only now.
      requestAnimationFrame(() => {
        elementAt(missed)?.dispatchEvent(new MouseEvent('contextmenu', missed));
      });
    }
  };

  // This can end with its menu open, such as when a load replaces both.
  signal.addEventListener('abort', () => {
    show(false);
  });

  return show;
};

export const WatchMenus = Mount.makeStream(
  'WatchMenus',
  { args: { open: Schema.Boolean, activate: Schema.optionalKey(Schema.Boolean) } },
  (node: HTMLElement, _args, changes) =>
    Stream.callback<OpenedMenu | null>(
      Effect.fnUntraced(function* (queue) {
        const signal = yield* Effect.abortSignal;

        const show = watch((menu) => {
          Queue.offerUnsafe(queue, menu);
        }, signal);

        const forgetLetters = typeLetters(node, signal);

        watchPointer(node, signal);

        const follow = ({ open, activate }: { open: boolean; activate?: boolean }) =>
          Effect.sync(() => {
            forgetLetters();
            show(open, activate);
          });

        yield* Stream.runForEach(changes, follow).pipe(Effect.forkScoped);
      }),
    ),
);

/** The window's one right-click menu. It opens for whatever element carries a `menuFor`. */
export const contextMenu = <M>(h: Html.H<M>, options: ContextMenu<M>): View.Node<M> => {
  const { menu, groups, label } = options;
  const actions = groups.flatMap((group) => group.actions);
  const openMethod = menu?.byKey === true ? 'keyboard' : 'mouse';

  const watching = WatchMenus({
    open: menu !== null,
    ...(options.activate === true && { activate: true }),
  }).pipe(Mount.map((next) => (next ? options.opened(next) : options.closed)));

  return Menu(h, {
    props: {
      open: menu !== null,
      openMethod,
      side: 'bottom',
      align: 'start',
      sideOffset: 2,
      collisionAvoidance: { align: 'shift' },
      finalFocus: false,
      items: actions.map(({ value, label: name, disabled }) => ({ value, label: name, disabled })),
      ...(menu ? { anchor: menu.anchor } : {}),
    },
    onEmit: {
      RequestedOpen: () => undefined,
      RequestedClose: () => options.closed,
      Picked: ({ value }) => options.picked(value),
      Highlighted: () => undefined,
      RequestedQuery: () => undefined,
      Settled: () => undefined,
    },
    view: (parts) => {
      const drawAction = ({ value, label: name, short, keys }: Action) => {
        const hint = keys ? keyHints(h, keys) : null;
        const spoken = short === undefined ? undefined : [name, ...(keys ?? [])].join(' ');

        return parts
          .item({ element: h.div, value })
          .class('menuItem', 'menuAction')
          .attr('aria-label', spoken)
          .children(h.span.class('menuName').children(short ?? name), hint);
      };

      const drawGroup = ({ name, actions: inside }: ActionGroup) => {
        const rows = h.div.children(inside.map(drawAction));

        return name === undefined ? rows.class('menuGroup') : namedMenuGroup(h, name, rows);
      };

      const popup = parts
        .popup(h.div)
        .class('menu')
        .attr('aria-label', label)
        .children(groups.map(drawGroup));

      return h.div
        .onMount(watching)
        .children(parts.positioner(h.div).class('menuPlace').children(popup));
    },
  });
};
