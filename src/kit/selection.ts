interface Point {
  page: number;
  line: number;
  offset: number;
}

type Side = 'left' | 'right';
export type Read = (index: number, signal?: AbortSignal) => Promise<string>;

export interface Passage {
  rows: readonly string[];
  line: number;
}

interface Endpoint extends Passage {
  offset: number;
}

const compare = (a: Point, b: Point) => a.page - b.page || a.line - b.line || a.offset - b.offset;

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

const readRange = async function* (first: number, last: number, read: Read) {
  for (let page = first; page <= last; page++) {
    yield read(page);
  }
};

export const selectedText = async (
  anchor: Point,
  focus: Point,
  side: Side,
  read: Read,
): Promise<string> => {
  const [first, last] = compare(anchor, focus) <= 0 ? [anchor, focus] : [focus, anchor];
  const result: string[] = [];

  let page = first.page;

  for await (const source of readRange(first.page, last.page, read)) {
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

    page++;
  }

  return result.join('\n');
};

const nodes = (root: ShadowRoot, side: Side) => {
  const selector = side === 'right' ? '[data-additions]' : '[data-deletions]';

  return root.querySelectorAll<HTMLElement>(selector + ' [data-line]');
};

const hit = (event: PointerEvent) => {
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

  const page = Number(root.host.closest<HTMLElement>('[data-page]')?.dataset.page);
  const side: Side = row.closest('[data-deletions]') ? 'left' : 'right';
  const line = Array.from(nodes(root, side)).indexOf(row);

  const caret = document.caretPositionFromPoint(event.clientX, event.clientY, {
    shadowRoots: [root],
  });

  if (!caret || !row.contains(caret.offsetNode)) {
    return undefined;
  }

  const range = document.createRange();

  range.selectNodeContents(row);
  range.setEnd(caret.offsetNode, caret.offset);

  return { side, point: { page, line, offset: range.toString().length } };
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

export const visibleReader =
  (read: Read, hidden: ReadonlySet<number>): Read =>
  (index, signal) =>
    hidden.has(index) ? Promise.resolve('') : read(index, signal);

const proseHit = (event: PointerEvent, passages: WeakMap<Element, Passage>) => {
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

export const selection = (
  node: HTMLElement,
  read: Read,
  signal: AbortSignal,
  passages: WeakMap<Element, Passage>,
): { paint: () => void; forget: (passage: Passage | undefined) => void } => {
  let anchor: Point | undefined;
  let focus: Point | undefined;
  let side: Side = 'right';
  let dragging = false;
  let begin: Endpoint | undefined;
  let finish: Endpoint | undefined;

  const paint = () => {
    if (begin && finish) {
      prosePaint(node, passages, begin, finish);
    }

    const highlight = new Highlight();

    if (anchor && focus) {
      const [first, last] = compare(anchor, focus) <= 0 ? [anchor, focus] : [focus, anchor];

      for (const host of node.querySelectorAll('diffs-container')) {
        const root = host.shadowRoot;
        const page = Number(host.closest<HTMLElement>('[data-page]')?.dataset.page);

        if (!root || page < first.page || page > last.page) {
          continue;
        }

        nodes(root, side).forEach((row, line) => {
          if (page === first.page && line < first.line) {
            return;
          }

          if (page === last.page && line > last.line) {
            return;
          }

          const range = document.createRange();

          range.selectNodeContents(row);
          const start = boundary(row, first.offset);
          const end = boundary(row, last.offset);

          if (start && page === first.page && line === first.line) {
            range.setStart(start.text, start.remaining);
          }

          if (end && page === last.page && line === last.line) {
            range.setEnd(end.text, end.remaining);
          }

          highlight.add(range);
        });
      }
    }

    CSS.highlights.set('review', highlight);
  };

  node.addEventListener(
    'click',
    (event) => {
      if (event.target instanceof Element && event.target.closest('button')) {
        begin = undefined;
        finish = undefined;
        anchor = undefined;
        focus = undefined;
        dragging = false;
        CSS.highlights.delete('prose');
        CSS.highlights.delete('review');
      }
    },
    { signal, capture: true },
  );

  node.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== 0) {
        return;
      }

      CSS.highlights.delete('prose');
      begin = proseHit(event, passages);
      finish = begin;
      const target = hit(event);

      anchor = target?.point;
      focus = anchor;
      dragging = Boolean(target ?? begin);
      paint();

      if (!target && !begin) {
        return;
      }

      side = target?.side ?? side;
      event.preventDefault();
      node.focus({ preventScroll: true });
    },
    { signal },
  );

  node.addEventListener(
    'pointermove',
    (event) => {
      if (!dragging) {
        return;
      }

      const target = hit(event);

      if (begin) {
        const point = proseHit(event, passages);

        if (point?.rows === begin.rows) {
          finish = point;
          paint();
        }

        return;
      }

      if (target?.side !== side) {
        return;
      }

      focus = target.point;
      paint();
    },
    { signal },
  );

  globalThis.addEventListener(
    'pointerup',
    () => {
      dragging = false;
    },
    { signal },
  );

  node.addEventListener(
    'keydown',
    (event) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'c') {
        return;
      }

      if (begin && finish) {
        event.preventDefault();

        const text = proseCopy(begin, finish);

        if (text === undefined) {
          return;
        }

        delete node.dataset.error;

        navigator.clipboard.writeText(text).catch(() => {
          if (!signal.aborted) {
            node.dataset.error = 'Could not copy selection';
          }
        });

        return;
      }

      if (!anchor || !focus || !compare(anchor, focus)) {
        return;
      }

      event.preventDefault();
      delete node.dataset.error;
      const text = selectedText(anchor, focus, side, (page) => read(page, signal));
      const blob = text.then((value) => new Blob([value], { type: 'text/plain' }));

      navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]).catch(() => {
        if (!signal.aborted) {
          node.dataset.error = 'Could not copy selection';
        }
      });
    },
    { signal },
  );

  signal.addEventListener('abort', () => {
    CSS.highlights.delete('review');
    CSS.highlights.delete('prose');
    delete node.dataset.error;
  });

  const forget = (passage: Passage | undefined) => {
    if (passage && begin?.rows === passage.rows) {
      begin = undefined;
      finish = undefined;
      dragging = false;
      CSS.highlights.delete('prose');
    }
  };

  return { paint, forget };
};
