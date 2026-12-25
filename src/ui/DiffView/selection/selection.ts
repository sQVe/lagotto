import { onMac } from '../../../kit/keyboard/platform.ts';
import { latestCopy } from '../../../kit/latestCopy.ts';
import { setMenu } from '../../../kit/overlays/contextMenu.ts';
import { lineHeightOf } from '../../../kit/style/rowHeights.ts';
import type { Side } from '../layout/place.ts';
import type { Row } from '../prose/markdown.ts';
import type { DocumentView } from '../prose/prose.ts';
import {
  boundary,
  emptyCell,
  inOrder,
  lineBeside,
  lineCopies,
  linesOf,
  markRanges,
  numberAt,
  numberCell,
  pageOf,
  pagesBetween,
  sideOf,
  wholeLines,
} from './codeRange.ts';
import type { CodeRange, Point } from './codeRange.ts';
import { pickedText, selectedText } from './copiedText.ts';
import type { Read } from './copiedText.ts';
import { dropLine, isOnlyPick, pickLines, toggleHunk } from './picks.ts';
import type { Blocks, Hunk, Pick } from './picks.ts';

export interface Passage {
  rows: readonly string[];
  line: number;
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
      /** Where it starts in the text of its first row, and ends in that of its last one. */
      readonly from: number;
      readonly to: number;
    }
  | Blocks;

type SelectionState =
  | { kind: 'code'; anchor: Point; focus: Point; side: Side; dragging: boolean }
  | { kind: 'prose'; anchor: Endpoint; focus: Endpoint; dragging: boolean }
  /** Whole lines and blocks. A drag stretches the last pick from the anchor. */
  | { kind: 'whole'; picks: readonly Pick[]; anchor?: CodeRange; dragging: boolean };

interface Pressed {
  readonly state: Extract<SelectionState, { kind: 'code' | 'prose' }>;
  readonly text: string;
}

const isEmpty = (a: Point, b: Point) =>
  a.page === b.page && a.line === b.line && a.offset === b.offset;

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
/** What the reader can use without changing the selection. */
const ownParts = '.partButton, .comment';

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

const isOwnPart = ({ target }: Event) =>
  target instanceof Element && target.closest(ownParts) !== null;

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

/** The rows of a document with selected text, and where it starts and ends in them. */
const proseSelected = (a: Endpoint, b: Endpoint): Selected => {
  const { first, last } = proseRange(a, b);
  const { rows } = a;
  const isOne = first.line === last.line;
  const isPast = !isOne && first.offset > 0 && first.offset === rows[first.line]?.length;
  const isBefore = !isOne && last.offset === 0;
  const end = last.line - Number(isBefore);

  return {
    kind: 'prose',
    rows,
    first: first.line + Number(isPast),
    last: end,
    from: isPast ? 0 : first.offset,
    to: isBefore ? (rows[end]?.length ?? 0) : last.offset,
  };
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

/** Where the first selected line of a rendered row is, or its first line when all of it is selected. */
export const firstLineIn = (row: HTMLElement): { top: number; height: number } | undefined => {
  const text = row.querySelector('.prose');

  if (!text) {
    return undefined;
  }

  const all = document.createRange();

  all.selectNodeContents(text);

  const painted = Array.from(CSS.highlights.get('prose') ?? []).find(
    (range) => range instanceof Range && text.contains(range.startContainer),
  );

  const range = painted instanceof Range ? painted : all;
  const line = Array.from(range.getClientRects()).find(({ width }) => width > 0);
  const height = lineHeightOf(text);
  const middle = line && line.top + line.height / 2 - row.getBoundingClientRect().top;

  return middle === undefined ? undefined : { top: middle - height / 2, height };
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
  if (selected?.kind === 'whole') {
    return selected.picks.flatMap((pick) => (pick.kind === 'code' ? pick.ranges : []));
  }

  if (selected?.kind !== 'code') {
    return [];
  }

  const [first, last] = inOrder(selected.anchor, selected.focus, pages);

  return [{ side: selected.side, first, last }];
};

const hasText = (selected: SelectionState | undefined) => {
  if (selected?.kind === 'whole') {
    return true;
  }

  if (selected?.kind === 'prose') {
    return proseCopy(selected.anchor, selected.focus) !== undefined;
  }

  return selected !== undefined && !isEmpty(selected.anchor, selected.focus);
};

/** What another pick is added to. Selected code counts as whole lines from then on. */
const picksOf = (
  selected: SelectionState | undefined,
  pages: readonly number[],
): readonly Pick[] => {
  if (selected?.kind === 'whole') {
    return selected.picks;
  }

  if (selected?.kind !== 'code' || !hasText(selected)) {
    return [];
  }

  return rangesOf(selected, pages).map(({ side, first, last }) => ({
    kind: 'code',
    ranges: [wholeLines(side, first, last)],
  }));
};

/** The lines that a selection stretches from, when the reader goes on with Shift. */
const startOf = (
  selected: SelectionState | undefined,
  side: Side,
  pages: readonly number[],
): CodeRange | undefined => {
  if (selected?.kind === 'whole' && selected.anchor) {
    return selected.anchor;
  }

  const pick = picksOf(selected, pages).at(-1);
  const ranges = pick?.kind === 'code' ? pick.ranges : [];

  return ranges.find((range) => range.side === side) ?? ranges[0];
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
  /** Where a page or a block is, counted down the screen. */
  placeOf: (part: number | Row) => number,
  copying: (step: 'started' | 'failed') => void,
  /** There is something to copy, or no longer. */
  offering: (available: boolean) => void,
  /** The reader finished a selection, or it is gone. */
  selecting: () => void,
  /** The hunk whose edge is under the pointer. */
  hunkAt: (event: MouseEvent) => Promise<Hunk | undefined> | undefined,
): {
  paint: () => void;
  /** Lights up what a click will select, or nothing. */
  light: (hunk: Hunk | undefined) => void;
  /** Selects a hunk instead of what was selected. */
  select: (hunk: Hunk) => void;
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
  /** The hunks that were clicked, until they are read. */
  const picking = new Set<Promise<Hunk | undefined>>();

  // A right-click offers to copy only while there is something to copy.
  const offerCopy = () => {
    const available = hasText(selected);

    if (available === offered) {
      return;
    }

    offered = available;
    offering(available);

    if (available) {
      setMenu(node, 'selection');
    } else {
      delete node.dataset.menu;
    }
  };

  const pickedBlocks = () =>
    selected?.kind === 'whole' ? selected.picks.filter((pick) => pick.kind === 'blocks') : [];

  const paintLines = () => {
    const ranges = selected?.kind === 'whole' ? rangesOf(selected, pages()) : [];
    const litRanges = lit?.kind === 'code' ? lit.ranges : [];

    for (const host of node.querySelectorAll('diffs-container')) {
      markRanges(host, 'data-selected', ranges, pages());
      markRanges(host, 'data-lit', litRanges, pages());
    }
  };

  const paintBlocks = () => {
    const inPicks = pickedBlocks().flatMap(({ blocks }) => blocks);
    const picked = new Set(inPicks);
    const litBlocks = lit?.kind === 'blocks' ? lit.blocks : [];

    for (const element of node.querySelectorAll('.documentRow')) {
      const row = rowOf(element);

      element.toggleAttribute('data-selected', row !== undefined && picked.has(row));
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

  const deselect = () => {
    const had = selected !== undefined;

    selected = undefined;
    paintWhole();
    offerCopy();
    CSS.highlights.delete('prose');
    CSS.highlights.delete('review');

    if (had) {
      selecting();
    }
  };

  const clear = () => {
    picking.clear();
    deselect();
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

  const showPicks = (picks: readonly Pick[], anchor?: CodeRange) => {
    if (picks.length === 0) {
      deselect();

      return;
    }

    CSS.highlights.delete('prose');
    CSS.highlights.delete('review');
    selected = { kind: 'whole', picks, dragging: false, ...(anchor ? { anchor } : {}) };
    paint();
    selecting();
  };

  const pickHunk = (reading: Promise<Hunk | undefined>, replaced: readonly Pick[]) => {
    picking.add(reading);

    const finish = (hunk?: Hunk) => {
      if (!picking.delete(reading) || signal.aborted) {
        return;
      }

      const isHere = hunk?.kind === 'blocks' || hunk?.ranges.every(isShown);

      if (!hunk || isHere !== true || isOnlyPick(replaced, hunk, pages())) {
        return;
      }

      const picks = picksOf(selected, pages());

      // The reader can already be dragging the last pick.
      if (selected?.kind === 'whole' && selected.dragging) {
        selected.picks = [...toggleHunk(picks.slice(0, -1), hunk, pages()), ...picks.slice(-1)];
        paint();
      } else {
        showPicks(toggleHunk(picks, hunk, pages()));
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
    kept: readonly Pick[],
  ): SelectionState => {
    const start = event.shiftKey ? startOf(before, line.side, pages()) : undefined;
    const end = start && lineBeside(event, start.side);
    const anchor = start && end ? start : line;
    const picks = [...kept, pickLines(anchor, end ?? line, pages())];

    CSS.highlights.delete('prose');
    CSS.highlights.delete('review');

    return { kind: 'whole', anchor, picks, dragging: true };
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

  /** The only selected line, pressed again. Letting go there clears it, and a drag starts anew. */
  let pressedAgain: CodeRange | undefined;

  /** A drag that leaves the line selects after all. */
  const dropAgain = ({ first }: CodeRange) => {
    if (first.page !== pressedAgain?.first.page || first.line !== pressedAgain.first.line) {
      pressedAgain = undefined;
    }
  };

  const pressLine = (
    event: MouseEvent,
    adds: boolean,
    line: CodeRange,
    before: SelectionState | undefined,
    replaced: readonly Pick[],
  ) => {
    const kept = adds ? picksOf(before, pages()) : [];
    const cell = adds && !event.shiftKey ? numberCell(event) : undefined;
    const left = cell && dropLine(kept, lineCopies(cell), pages());

    if (left) {
      showPicks(left, line);

      return;
    }

    const isAgain = isOnlyPick(replaced, { kind: 'code', ranges: [line] }, pages());

    pressedAgain = isAgain && !event.shiftKey ? line : undefined;
    selected = pressNumber(event, line, before, kept);
    paint();
  };

  /** The line beside an empty cell, for a selection that Shift stretches to there. */
  const besideEmpty = (event: MouseEvent) => {
    const start =
      event.shiftKey && emptyCell(event) ? startOf(selected, 'right', pages()) : undefined;

    return start && lineBeside(event, start.side);
  };

  /** Starts a selection, or changes the one there is, and says whether it did. */
  const press = (
    event: MouseEvent,
    adds: boolean,
    line: CodeRange | undefined,
    hunk: Promise<Hunk | undefined> | undefined,
  ) => {
    const before = selected;
    const replaced = !adds && before?.kind === 'whole' ? before.picks : [];

    pressedAgain = undefined;

    if (!adds || !(line ?? hunk)) {
      clear();
    }

    if (hunk) {
      pickHunk(hunk, replaced);
    } else if (line) {
      pressLine(event, adds, line, before, replaced);
    } else {
      selected = pressed(event)?.state;
      paint();

      return selected !== undefined;
    }

    return true;
  };

  const pressAt = (event: MouseEvent) => {
    const line = numberAt(event) ?? besideEmpty(event);
    const hunk = event.shiftKey ? undefined : hunkAt(event);
    const adds = onMac ? event.metaKey : event.ctrlKey;
    const isMissed = adds && !(line ?? hunk) && selected?.kind === 'whole';

    // A click that just misses a number must not cost the reader all the lines picked so far.
    return isMissed || press(event, adds, line, hunk);
  };

  node.addEventListener(
    'pointerdown',
    (event) => {
      const opensMenu = onMac && event.ctrlKey;
      const onButton = isOwnPart(event);

      if (event.button !== 0 || opensMenu || onButton) {
        return;
      }

      down = { x: event.clientX, y: event.clientY };

      if (pressAt(event)) {
        event.preventDefault();
        node.focus({ preventScroll: true });
      }
    },
    { signal },
  );

  // The browser selects no word itself, because pointerdown takes over the selection.
  node.addEventListener(
    'dblclick',
    (event) => {
      if (isOwnPart(event)) {
        return;
      }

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
    if (selected?.dragging !== true) {
      return;
    }

    selected.dragging = false;

    if (pressedAgain) {
      pressedAgain = undefined;
      clear();
    } else {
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

      if (selected.kind === 'whole') {
        const { anchor, picks } = selected;
        const line = anchor && lineBeside(event, anchor.side);

        if (!line) {
          return;
        }

        dropAgain(line);
        selected.picks = [...picks.slice(0, -1), pickLines(anchor, line, pages())];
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

  const textOf = async (code: Extract<SelectionState, { kind: 'code' | 'whole' }>) => {
    const copyable = { pages: pages(), read, signal };

    return code.kind === 'code'
      ? selectedText(code.anchor, code.focus, code.side, copyable)
      : pickedText(code.picks, copyable, placeOf);
  };

  const copy = () => {
    const isTextless =
      selected?.kind === 'whole' &&
      selected.picks.every((pick) => pick.kind === 'blocks' && pick.text === '');

    if (!selected || !hasText(selected) || isTextless) {
      return false;
    }

    copying('started');

    if (selected.kind === 'prose') {
      const prose = proseCopy(selected.anchor, selected.focus) ?? '';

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
      const isCopy = modifier && event.key.toLowerCase() === 'c';

      if (isCopy && !isOwnPart(event) && copy()) {
        event.preventDefault();
      }
    },
    { signal },
  );

  signal.addEventListener('abort', clear);

  const forget = ({ rows, passages: texts }: DocumentView) => {
    const passage = texts.values().next().value;
    const isText = selected?.kind === 'prose' && selected.anchor.rows === passage?.rows;

    const isBlocks = pickedBlocks().some(({ blocks }) => blocks.some((row) => rows.includes(row)));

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

    if (selected.kind === 'prose') {
      return [proseSelected(selected.anchor, selected.focus)];
    }

    const code = rangesOf(selected, pages()).map(({ side, first, last }) => ({
      kind: 'code' as const,
      side,
      first,
      last,
      pages: pagesBetween(first, last, pages()),
    }));

    return [...code, ...pickedBlocks()];
  };

  const isPicking = () => picking.size > 0;

  const select = (hunk: Hunk) => {
    if (hunk.kind === 'blocks' || hunk.ranges.every(isShown)) {
      showPicks([hunk]);
    }
  };

  return { paint, light, select, isPicking, retain, forget, copy, selected: current, clear };
};
