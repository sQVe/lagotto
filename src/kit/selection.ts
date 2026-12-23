import {
  inOrder,
  lineBeside,
  linesOf,
  markRanges,
  numberAt,
  pageOf,
  pagesBetween,
  sideOf,
  spanOf,
  wholeLines,
} from './codeRange.ts';
import type { CodeRange, Point } from './codeRange.ts';
import { setMenu } from './contextMenu.ts';
import { latestCopy } from './latestCopy.ts';
import type { Row } from './markdown.ts';
import type { Side } from './place.ts';
import { onMac } from './platform.ts';
import type { DocumentView } from './prose.ts';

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

/** A selected part: code from one point to another in one version, or some rows of a document. */
export type Selected =
  | (CodeRange & { readonly kind: 'code'; readonly pages: readonly number[] })
  | {
      readonly kind: 'prose';
      readonly rows: readonly string[];
      readonly first: number;
      readonly last: number;
    }
  | Blocks;

/** Whole blocks of a document, also those without text, and what copying them gives. */
interface Blocks {
  readonly kind: 'blocks';
  readonly blocks: readonly Row[];
  readonly text: string;
}

/** All that J and K stop at as one change. Code has a range for each version. */
export type Hunk = { readonly kind: 'code'; readonly ranges: readonly CodeRange[] } | Blocks;

type SelectionState =
  | { kind: 'code'; anchor: Point; focus: Point; side: Side; dragging: boolean }
  | { kind: 'prose'; anchor: Endpoint; focus: Endpoint; dragging: boolean }
  /** Whole lines of one version, stretched from an anchor, or a hunk with a range for each. */
  | { kind: 'lines'; anchor?: CodeRange; ranges: readonly CodeRange[]; dragging: boolean }
  | (Blocks & { dragging: false });

interface Pressed {
  readonly state: Extract<SelectionState, { kind: 'code' | 'prose' }>;
  readonly text: string;
}

const isEmpty = (a: Point, b: Point) =>
  a.page === b.page && a.line === b.line && a.offset === b.offset;

const linesWithSigns = (text: string, side: Side) => {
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
    .filter((line) => line.startsWith(' ') || line.startsWith(marker));
};

const lines = (text: string, side: Side) => linesWithSigns(text, side).map((line) => line.slice(1));

/** Says for each line of the new version whether it is added. */
const addedIn = (text: string) => linesWithSigns(text, 'right').map((line) => line.startsWith('+'));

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

/** The text of a hunk in the new version, or in the old one when the hunk only removes lines. */
export const hunkText = async (
  ranges: readonly CodeRange[],
  copyable: Copyable,
): Promise<string> => {
  const copyRange = async ({ first, last, side }: CodeRange) =>
    selectedText(first, last, side, copyable);

  const [left, right] = (['left', 'right'] as const).map((side) =>
    ranges.find((range) => range.side === side),
  );

  if (!left || !right) {
    const only = left ?? right;

    return only ? copyRange(only) : '';
  }

  const { first, last } = right;
  const range = pagesBetween(first, last, copyable.pages);
  let place = 0;

  for await (const source of readRange({ ...copyable, pages: range })) {
    const page = range[place++];
    const from = page === first.page ? first.line : 0;
    const to = page === last.page ? last.line + 1 : Infinity;

    if (addedIn(source).slice(from, to).includes(true)) {
      return copyRange(right);
    }
  }

  return copyRange(left);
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

/** The selected code. */
const rangesOf = (
  selected: SelectionState | undefined,
  pages: readonly number[],
): readonly CodeRange[] => {
  if (!selected || selected.kind === 'prose' || selected.kind === 'blocks') {
    return [];
  }

  if (selected.kind !== 'code') {
    return selected.ranges;
  }

  const [first, last] = inOrder(selected.anchor, selected.focus, pages);

  return [{ side: selected.side, first, last }];
};

const hasText = (selected: SelectionState | undefined) => {
  if (selected?.kind === 'lines' || selected?.kind === 'blocks') {
    return true;
  }

  if (selected?.kind === 'prose') {
    return proseCopy(selected.anchor, selected.focus) !== undefined;
  }

  return selected !== undefined && !isEmpty(selected.anchor, selected.focus);
};

/** The lines that a selection stretches from, when the reader goes on with Shift. */
const startOf = (
  selected: SelectionState | undefined,
  side: Side,
  pages: readonly number[],
): CodeRange | undefined => {
  if (selected?.kind === 'lines') {
    const { anchor, ranges } = selected;

    return anchor ?? ranges.find((range) => range.side === side) ?? ranges[0];
  }

  if (selected?.kind !== 'code' || !hasText(selected)) {
    return undefined;
  }

  const [first, last] = inOrder(selected.anchor, selected.focus, pages);

  return wholeLines(selected.side, first, last);
};

export const selection = (
  pane: HTMLElement,
  node: HTMLElement,
  read: Read,
  signal: AbortSignal,
  passages: WeakMap<Element, Passage>,
  /** The block of a document that an element draws. */
  rowOf: (element: Element) => Row | undefined,
  pages: () => readonly number[],
  copying: (step: 'started' | 'failed') => void,
  /** The reader finished a selection, or it is gone. */
  selecting: () => void,
  /** The hunk whose edge is under the pointer. */
  hunkAt: (event: MouseEvent) => Promise<Hunk | undefined> | undefined,
): {
  paint: () => void;
  /** Lights up what a click will select, or nothing. */
  light: (hunk: Hunk | undefined) => void;
  /** Whether a clicked hunk is still being read. */
  isPicking: () => boolean;
  retain: (before: readonly number[], after: readonly number[]) => void;
  /** Clears a selection in a document that goes away. */
  forget: (document: DocumentView) => void;
  /** Copies the selected text, and says whether there was any. */
  copy: () => boolean;
  /** What is selected, once the reader has let go. */
  selected: () => readonly Selected[];
  clear: () => void;
} => {
  let selected: SelectionState | undefined;
  let offered = false;
  let lit: Hunk | undefined;
  /** The hunk that was clicked last, until it is read. */
  let picking: Promise<Hunk | undefined> | undefined;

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

  const paintLines = () => {
    const ranges = selected?.kind === 'lines' ? selected.ranges : [];
    const litRanges = lit?.kind === 'code' ? lit.ranges : [];

    for (const host of node.querySelectorAll('diffs-container')) {
      markRanges(host, 'data-selected', ranges, pages());
      markRanges(host, 'data-lit', litRanges, pages());
    }
  };

  const paintBlocks = () => {
    const picked = selected?.kind === 'blocks' ? selected.blocks : [];
    const litBlocks = lit?.kind === 'blocks' ? lit.blocks : [];

    for (const element of node.querySelectorAll('.documentRow')) {
      const row = rowOf(element);

      element.toggleAttribute('data-selected', row !== undefined && picked.includes(row));
      element.toggleAttribute('data-lit', row !== undefined && litBlocks.includes(row));
    }
  };

  const paintWhole = () => {
    paintLines();
    paintBlocks();
  };

  const light = (hunk: Hunk | undefined) => {
    lit = hunk;
    paintWhole();
  };

  const clear = () => {
    const had = selected !== undefined;

    selected = undefined;
    picking = undefined;
    paintWhole();
    offerCopy();
    CSS.highlights.delete('prose');
    CSS.highlights.delete('review');

    if (had) {
      selecting();
    }
  };

  const paint = () => {
    offerCopy();
    paintWhole();

    if (!selected) {
      return;
    }

    if (selected.kind === 'prose') {
      prosePaint(node, passages, selected.anchor, selected.focus);
    } else if (selected.kind === 'code') {
      codePaint(node, selected, pages());
    }
  };

  // Its file can close while the hunk is read.
  const isShown = ({ first, last }: CodeRange) =>
    pages().includes(first.page) && pages().includes(last.page);

  const showHunk = (hunk: Hunk) => {
    if (hunk.kind === 'blocks') {
      selected = { ...hunk, dragging: false };
    } else if (hunk.ranges.every(isShown)) {
      selected = { kind: 'lines', ranges: hunk.ranges, dragging: false };
    } else {
      return;
    }

    paint();
    selecting();
  };

  const pickHunk = (reading: Promise<Hunk | undefined>) => {
    picking = reading;

    const finish = (hunk?: Hunk) => {
      if (picking !== reading || signal.aborted) {
        return;
      }

      picking = undefined;

      if (hunk) {
        showHunk(hunk);
      }
    };

    reading.then(finish).catch(() => {
      finish();
    });
  };

  /** Selects the line whose number is under the pointer, or with Shift all lines up to it. */
  const pressNumber = (
    event: MouseEvent,
    line: CodeRange,
    before: SelectionState | undefined,
  ): SelectionState => {
    const start = event.shiftKey ? startOf(before, line.side, pages()) : undefined;
    const end = start && lineBeside(event, start.side);
    const anchor = start && end ? start : line;

    return {
      kind: 'lines',
      anchor,
      ranges: [spanOf(anchor, end ?? line, pages())],
      dragging: true,
    };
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
  const pressed = (event: MouseEvent): Pressed | undefined => {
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

      const before = selected;
      const line = numberAt(event);
      const hunk = event.shiftKey ? undefined : hunkAt(event);

      clear();
      down = { x: event.clientX, y: event.clientY };

      if (hunk) {
        pickHunk(hunk);
        event.preventDefault();
        node.focus({ preventScroll: true });

        return;
      }

      selected = line ? pressNumber(event, line, before) : pressed(event)?.state;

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

      if (selected.kind === 'lines') {
        const { anchor } = selected;
        const line = anchor && lineBeside(event, anchor.side);

        if (!line) {
          return;
        }

        selected.ranges = [spanOf(anchor, line, pages())];
      } else if (selected.kind === 'prose') {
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

  const textOf = async (code: Extract<SelectionState, { kind: 'code' | 'lines' }>) => {
    const copyable = { pages: pages(), read, signal };

    if (code.kind === 'code') {
      return selectedText(code.anchor, code.focus, code.side, copyable);
    }

    return hunkText(code.ranges, copyable);
  };

  const copy = () => {
    const isTextless = selected?.kind === 'blocks' && selected.text === '';

    if (!selected || !hasText(selected) || isTextless) {
      return false;
    }

    copying('started');

    if (selected.kind === 'prose' || selected.kind === 'blocks') {
      const prose =
        selected.kind === 'blocks'
          ? selected.text
          : (proseCopy(selected.anchor, selected.focus) ?? '');

      latestCopy(navigator.clipboard.writeText(prose)).catch(copyFailed);

      return true;
    }

    const text = textOf(selected);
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

  const forget = ({ rows, passages: texts }: DocumentView) => {
    const passage = texts.values().next().value;
    const isText = selected?.kind === 'prose' && selected.anchor.rows === passage?.rows;

    const isBlocks =
      selected?.kind === 'blocks' && selected.blocks.some((row) => rows.includes(row));

    if (isText || isBlocks) {
      clear();
    }
  };

  // Clears a selection that would cover other code once the pages change.
  const retain = (before: readonly number[], after: readonly number[]) => {
    const isMoved = rangesOf(selected, before).some(({ first, last }) => {
      const kept = pagesBetween(first, last, after);
      const covered = pagesBetween(first, last, before);

      return kept.join(',') !== covered.join(',');
    });

    if (isMoved) {
      clear();
    }
  };

  const current = (): readonly Selected[] => {
    if (!selected || selected.dragging || !hasText(selected)) {
      return [];
    }

    if (selected.kind === 'blocks') {
      return [selected];
    }

    if (selected.kind === 'prose') {
      const { first, last } = proseRange(selected.anchor, selected.focus);
      const { rows } = selected.anchor;
      const isOne = first.line === last.line;
      const isPast = first.offset > 0 && first.offset === rows[first.line]?.length;
      const start = first.line + Number(isPast && !isOne);
      const end = last.line - Number(last.offset === 0 && !isOne);

      return [{ kind: 'prose', rows, first: start, last: end }];
    }

    return rangesOf(selected, pages()).map(({ side, first, last }) => ({
      kind: 'code',
      side,
      first,
      last,
      pages: pagesBetween(first, last, pages()),
    }));
  };

  const isPicking = () => picking !== undefined;

  return { paint, light, isPicking, retain, forget, copy, selected: current, clear };
};
