import { setMenu } from './contextMenu.ts';
import { latestCopy } from './latestCopy.ts';
import type { Side } from './place.ts';
import { onMac } from './platform.ts';

interface Point {
  page: number;
  line: number;
  offset: number;
}

export type Read = (index: number, signal?: AbortSignal) => Promise<string>;

export interface Passage {
  rows: readonly string[];
  line: number;
}

interface Copyable {
  /** The pages on screen, from the top down. */
  readonly pages: readonly number[];
  readonly read: Read;
  readonly signal?: AbortSignal;
}

interface Endpoint extends Passage {
  offset: number;
}

/** What is selected: code from one point to another in one version, or some rows of a document. */
export type Selected =
  | {
      readonly kind: 'code';
      readonly side: Side;
      readonly first: Point;
      readonly last: Point;
      readonly pages: readonly number[];
    }
  | {
      readonly kind: 'prose';
      readonly rows: readonly string[];
      readonly first: number;
      readonly last: number;
    };

type SelectionState =
  | { kind: 'code'; anchor: Point; focus: Point; side: Side; dragging: boolean }
  | { kind: 'prose'; anchor: Endpoint; focus: Endpoint; dragging: boolean };

// Page numbers do not rise down the screen when files are regrouped, so `pages` says which is first.
const inOrder = (a: Point, b: Point, pages: readonly number[]) => {
  const distance = pages.indexOf(a.page) - pages.indexOf(b.page);

  return (distance || a.line - b.line || a.offset - b.offset) <= 0
    ? ([a, b] as const)
    : ([b, a] as const);
};

const pagesBetween = (a: Point, b: Point, pages: readonly number[]) => {
  const [first, last] = inOrder(a, b, pages);

  return pages.slice(pages.indexOf(first.page), pages.indexOf(last.page) + 1);
};

const isEmpty = (a: Point, b: Point) =>
  a.page === b.page && a.line === b.line && a.offset === b.offset;

const lines = (text: string, side: Side) => {
  // Search by LF only: a multiline regex also starts lines after U+2028 and U+2029.
  const header = text.startsWith('@@ ') ? -1 : text.indexOf('\n@@ ');

  if (header === -1 && !text.startsWith('@@ ')) {
    return [];
  }

  const start = header + 1;

  const marker = side === 'right' ? '+' : '-';

  return text
    .slice(start)
    .split('\n')
    .filter((line) => line.startsWith(' ') || line.startsWith(marker))
    .map((line) => line.slice(1));
};

const readRange = async function* ({ pages, read, signal }: Copyable) {
  for (const page of pages) {
    yield read(page, signal);
  }
};

export const selectedText = async (
  anchor: Point,
  focus: Point,
  side: Side,
  copyable: Copyable,
): Promise<string> => {
  const { pages } = copyable;
  const [first, last] = inOrder(anchor, focus, pages);
  // Taken before the first read, so a filter used while pages load cannot change what is copied.
  const range = pagesBetween(anchor, focus, pages);
  const result: string[] = [];

  let place = 0;

  for await (const source of readRange({ ...copyable, pages: range })) {
    const page = range[place];
    const rows = lines(source, side);

    for (const [line, text] of rows.entries()) {
      if (page === first.page && line < first.line) {
        continue;
      }

      if (page === last.page && line > last.line) {
        break;
      }

      const from = page === first.page && line === first.line ? first.offset : 0;
      const to = page === last.page && line === last.line ? last.offset : text.length;

      result.push(text.slice(from, to));
    }

    place++;
  }

  return result.join('\n');
};

// An apostrophe belongs to a word in a short ending such as “don't”, but not in f'text'.
const runs =
  /[\p{L}\p{M}\p{N}_]+(?:['’]\p{L}{1,2}(?![\p{L}\p{M}\p{N}_'’]))?|[^\S\n]+|[^\p{L}\p{M}\p{N}_\s]+/gu;

/**
 * Where the word that holds a character starts and ends. Signs or spaces in a row count as one too.
 * Past the end of the line, it is the last one.
 */
export const wordAt = (text: string, character: number): readonly [number, number] => {
  const words = Array.from(
    text.matchAll(runs),
    ({ 0: run, index }) => [index, index + run.length] as const,
  );

  return words.find(([, end]) => character < end) ?? words.at(-1) ?? [0, 0];
};

const partButton = '.partButton';

/** How many pixels the pointer can move during a double-click. */
const stillWithin = 4;

const drawnLines = {
  left: '[data-deletions] [data-line], [data-unified] [data-line]:not([data-line-type="change-addition"])',
  right:
    '[data-additions] [data-line], [data-unified] [data-line]:not([data-line-type="change-deletion"])',
};

/** The lines of one version on a drawn page, from the top down. */
export const linesOf = (root: ShadowRoot, side: Side): HTMLElement[] =>
  Array.from(root.querySelectorAll<HTMLElement>(drawnLines[side]));

const pageOf = (element: Element) =>
  Number(element.closest<HTMLElement>('[data-page]')?.dataset.page);

const sideOf = (row: HTMLElement): Side =>
  row.closest('[data-deletions]') || row.dataset.lineType === 'change-deletion' ? 'left' : 'right';

/** The character under the pointer. A selection skips the lines that its version does not have. */
const hit = (event: MouseEvent, selecting?: Side) => {
  const row = event
    .composedPath()
    .find((item) => item instanceof HTMLElement && item.hasAttribute('data-line'));

  if (!(row instanceof HTMLElement)) {
    return undefined;
  }

  const root = row.getRootNode();

  if (!(root instanceof ShadowRoot)) {
    return undefined;
  }

  const page = pageOf(root.host);
  const side = selecting ?? sideOf(row);
  const line = linesOf(root, side).indexOf(row);

  if (line === -1) {
    return undefined;
  }

  const caret = document.caretPositionFromPoint(event.clientX, event.clientY, {
    shadowRoots: [root],
  });

  if (!caret || !row.contains(caret.offsetNode)) {
    return undefined;
  }

  const range = document.createRange();

  range.selectNodeContents(row);
  range.setEnd(caret.offsetNode, caret.offset);

  const point = { page, line, offset: range.toString().length };

  return { side, point, text: row.textContent };
};

/** Whether the pointer is over the character before the caret, which goes to the nearest gap. */
const isBeforeCaret = (event: MouseEvent) => {
  const [target] = event.composedPath();
  const root = target instanceof Node ? target.getRootNode() : undefined;

  const shadowRoots = root instanceof ShadowRoot ? [root] : [];
  const caret = document.caretPositionFromPoint(event.clientX, event.clientY, { shadowRoots });
  const box = caret?.getClientRect();

  return box ? event.clientX < box.left || event.clientY < box.top : false;
};

const boundary = (row: HTMLElement, offset: number) => {
  const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
  let remaining = offset;

  while (walker.nextNode()) {
    const text = walker.currentNode;
    const size = text.textContent?.length ?? 0;

    if (remaining <= size) {
      return { text, remaining };
    }

    remaining -= size;
  }

  return undefined;
};

const proseHit = (event: MouseEvent, passages: WeakMap<Element, Passage>) => {
  const row = event.target instanceof Element ? event.target.closest('.prose') : null;

  if (!row) {
    return undefined;
  }

  const passage = passages.get(row);
  const caret = document.caretPositionFromPoint(event.clientX, event.clientY);

  if (!passage || !caret || !row.contains(caret.offsetNode)) {
    return undefined;
  }

  const range = document.createRange();

  range.selectNodeContents(row);
  range.setEnd(caret.offsetNode, caret.offset);

  return { ...passage, offset: range.toString().length };
};

const proseRange = (a: Endpoint, b: Endpoint) => {
  const sameLine = a.line === b.line && a.offset <= b.offset;
  const forward = a.line < b.line || sameLine;
  const first = forward ? a : b;
  const last = forward ? b : a;

  return { first, last };
};

const prosePaint = (
  node: HTMLElement,
  passages: WeakMap<Element, Passage>,
  a: Endpoint,
  b: Endpoint,
) => {
  const { first, last } = proseRange(a, b);
  const highlight = new Highlight();

  for (const row of node.querySelectorAll<HTMLElement>('.prose')) {
    const passage = passages.get(row);

    if (passage?.rows !== a.rows || passage.line < first.line || passage.line > last.line) {
      continue;
    }

    const range = document.createRange();

    range.selectNodeContents(row);
    const start = boundary(row, first.offset);
    const end = boundary(row, last.offset);

    if (passage.line === first.line && start) {
      range.setStart(start.text, start.remaining);
    }

    if (passage.line === last.line && end) {
      range.setEnd(end.text, end.remaining);
    }

    highlight.add(range);
  }

  CSS.highlights.set('prose', highlight);
};

export const proseCopy = (a: Endpoint, b: Endpoint): string | undefined => {
  if (a.line === b.line && a.offset === b.offset) {
    return undefined;
  }

  const { first, last } = proseRange(a, b);
  const rows = a.rows.slice(first.line, last.line + 1);
  const end = rows.length - 1;

  rows[end] = rows[end]?.slice(0, last.offset) ?? '';
  rows[0] = rows[0]?.slice(first.offset) ?? '';

  return rows.join('\n');
};

const codePaint = (
  node: HTMLElement,
  { anchor, focus, side }: { anchor: Point; focus: Point; side: Side },
  pages: readonly number[],
) => {
  const highlight = new Highlight();
  const [first, last] = inOrder(anchor, focus, pages);
  const start = pages.indexOf(first.page);
  const end = pages.indexOf(last.page);

  for (const host of node.querySelectorAll('diffs-container')) {
    const root = host.shadowRoot;
    const page = pageOf(host);
    const place = pages.indexOf(page);

    if (!root || place < start || place > end) {
      continue;
    }

    linesOf(root, side).forEach((row, line) => {
      if (page === first.page && line < first.line) {
        return;
      }

      if (page === last.page && line > last.line) {
        return;
      }

      const range = document.createRange();

      range.selectNodeContents(row);
      const from = boundary(row, first.offset);
      const to = boundary(row, last.offset);

      if (from && page === first.page && line === first.line) {
        range.setStart(from.text, from.remaining);
      }

      if (to && page === last.page && line === last.line) {
        range.setEnd(to.text, to.remaining);
      }

      highlight.add(range);
    });
  }

  CSS.highlights.set('review', highlight);
};

/** The selected text, when it is within one line on screen, or nothing. */
export const selectedLine = (): string => {
  const [range, ...others] = ['review', 'prose'].flatMap((name) =>
    Array.from(CSS.highlights.get(name) ?? []),
  );

  const text = range instanceof Range && others.length === 0 ? range.toString() : '';
  const line = text.replace(/\n$/u, '');

  return line.includes('\n') ? '' : line;
};

const hasText = (selected: SelectionState | undefined) => {
  if (selected?.kind === 'prose') {
    return proseCopy(selected.anchor, selected.focus) !== undefined;
  }

  return selected !== undefined && !isEmpty(selected.anchor, selected.focus);
};

export const selection = (
  pane: HTMLElement,
  node: HTMLElement,
  read: Read,
  signal: AbortSignal,
  passages: WeakMap<Element, Passage>,
  pages: () => readonly number[],
  copying: (step: 'started' | 'failed') => void,
  /** The reader finished a selection, or it is gone. */
  selecting: () => void,
): {
  paint: () => void;
  retain: (before: readonly number[], after: readonly number[]) => void;
  forget: (passage: Passage | undefined) => void;
  /** Copies the selected text, and says whether there was any. */
  copy: () => boolean;
  /** What is selected, once the reader has let go. */
  selected: () => Selected | undefined;
  clear: () => void;
} => {
  let selected: SelectionState | undefined;
  let offered = false;

  // A right-click offers to copy only while there is something to copy.
  const offerCopy = () => {
    const available = hasText(selected);

    if (available === offered) {
      return;
    }

    offered = available;

    if (available) {
      setMenu(node, 'selection');
    } else {
      delete node.dataset.menu;
    }
  };

  const clear = () => {
    const had = selected !== undefined;

    selected = undefined;
    offerCopy();
    CSS.highlights.delete('prose');
    CSS.highlights.delete('review');

    if (had) {
      selecting();
    }
  };

  const paint = () => {
    offerCopy();

    if (!selected) {
      return;
    }

    if (selected.kind === 'prose') {
      prosePaint(node, passages, selected.anchor, selected.focus);
    } else {
      codePaint(node, selected, pages());
    }
  };

  pane.addEventListener(
    'click',
    (event) => {
      const button = event.target instanceof Element ? event.target.closest('button') : null;

      // Marking needs to know what is selected.
      if (button && !button.matches(partButton)) {
        clear();
      }
    },
    { signal, capture: true },
  );

  /** Where the button went down last. */
  let down = { x: 0, y: 0 };

  /** An empty selection where the pointer is, and the text of that line. */
  const pressed = (event: MouseEvent): { state: SelectionState; text: string } | undefined => {
    const prose = proseHit(event, passages);

    if (prose) {
      const state = { kind: 'prose', anchor: prose, focus: { ...prose }, dragging: true } as const;

      return { state, text: prose.rows[prose.line] ?? '' };
    }

    const target = hit(event);

    if (!target) {
      return undefined;
    }

    const { side, point, text } = target;

    return {
      state: { kind: 'code', anchor: point, focus: { ...point }, side, dragging: true },
      text,
    };
  };

  node.addEventListener(
    'pointerdown',
    (event) => {
      const opensMenu = onMac && event.ctrlKey;
      const onButton = event.target instanceof Element && event.target.closest(partButton) !== null;

      if (event.button !== 0 || opensMenu || onButton) {
        return;
      }

      clear();
      down = { x: event.clientX, y: event.clientY };
      selected = pressed(event)?.state;

      if (!selected) {
        return;
      }

      paint();
      event.preventDefault();
      node.focus({ preventScroll: true });
    },
    { signal },
  );

  // The browser selects no word itself, because pointerdown takes over the selection.
  node.addEventListener(
    'dblclick',
    (event) => {
      const found = pressed(event);
      const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);

      // The second press can turn into a drag, which selects for itself.
      if (!found || moved > stillWithin) {
        return;
      }

      const { state, text } = found;
      const [from, to] = wordAt(text, state.anchor.offset - Number(isBeforeCaret(event)));

      state.anchor.offset = from;
      state.focus.offset = to;
      state.dragging = false;
      selected = state;
      paint();
      selecting();
    },
    { signal },
  );

  const stopDragging = () => {
    if (selected?.dragging === true) {
      selected.dragging = false;
      selecting();
    }
  };

  globalThis.addEventListener('pointerup', stopDragging, { signal });
  globalThis.addEventListener('pointercancel', stopDragging, { signal });
  globalThis.addEventListener('blur', stopDragging, { signal });

  node.addEventListener(
    'pointermove',
    (event) => {
      if (selected?.dragging !== true) {
        return;
      }

      if ((event.buttons & 1) === 0) {
        stopDragging();

        return;
      }

      if (selected.kind === 'prose') {
        const point = proseHit(event, passages);

        if (point?.rows !== selected.anchor.rows) {
          return;
        }

        selected.focus = point;
      } else {
        const target = hit(event, selected.side);

        if (!target) {
          return;
        }

        selected.focus = target.point;
      }

      paint();
    },
    { signal },
  );

  const copyFailed = () => {
    if (!signal.aborted) {
      copying('failed');
    }
  };

  const copy = () => {
    if (!selected || !hasText(selected)) {
      return false;
    }

    copying('started');

    if (selected.kind === 'prose') {
      const prose = proseCopy(selected.anchor, selected.focus) ?? '';

      latestCopy(navigator.clipboard.writeText(prose)).catch(copyFailed);

      return true;
    }

    const { anchor, focus, side } = selected;
    const text = selectedText(anchor, focus, side, { pages: pages(), read, signal });
    const blob = text.then((value) => new Blob([value], { type: 'text/plain' }));

    const item = new ClipboardItem({ 'text/plain': blob });

    latestCopy(navigator.clipboard.write([item])).catch(copyFailed);

    return true;
  };

  node.addEventListener(
    'keydown',
    (event) => {
      const modifier = event.ctrlKey || event.metaKey;

      if (modifier && event.key.toLowerCase() === 'c' && copy()) {
        event.preventDefault();
      }
    },
    { signal },
  );

  signal.addEventListener('abort', clear);

  const forget = (passage: Passage | undefined) => {
    if (selected?.kind === 'prose' && selected.anchor.rows === passage?.rows) {
      clear();
    }
  };

  // Clears a selection that would cover other code once the pages change.
  const retain = (before: readonly number[], after: readonly number[]) => {
    if (selected?.kind !== 'code') {
      return;
    }

    const { anchor, focus } = selected;
    const kept = pagesBetween(anchor, focus, after);
    const covered = pagesBetween(anchor, focus, before);

    if (kept.join(',') !== covered.join(',')) {
      clear();
    }
  };

  const current = (): Selected | undefined => {
    if (!selected || selected.dragging || !hasText(selected)) {
      return undefined;
    }

    if (selected.kind === 'prose') {
      const { first, last } = proseRange(selected.anchor, selected.focus);
      const { rows } = selected.anchor;
      const isOne = first.line === last.line;
      const isPast = first.offset > 0 && first.offset === rows[first.line]?.length;
      const start = first.line + Number(isPast && !isOne);
      const end = last.line - Number(last.offset === 0 && !isOne);

      return { kind: 'prose', rows, first: start, last: end };
    }

    const { anchor, focus, side } = selected;
    const [first, last] = inOrder(anchor, focus, pages());

    return { kind: 'code', side, first, last, pages: pagesBetween(anchor, focus, pages()) };
  };

  return { paint, retain, forget, copy, selected: current, clear };
};
