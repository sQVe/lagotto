import { setTip } from '../../../kit/overlays/Tooltip.ts';
import { pixels } from '../../../kit/style/rowHeights.ts';
import type { Extent } from '../layout/connectedRows.ts';
import { countStarts, pagesIn } from '../layout/place.ts';
import type { Side, Spot } from '../layout/place.ts';
import type { Block } from '../layout/reviewLayout.ts';
import { drawnIn } from '../mounted.ts';
import type { Mounted, MountedBlocks } from '../mounted.ts';
import { curvesOf, svg } from './bandShapes.ts';
import type { Room } from './bandShapes.ts';

export interface MoveContext {
  readonly signal: AbortSignal;
  readonly node: HTMLElement;
  readonly canvas: HTMLElement;
  readonly mounted: MountedBlocks;
  readonly blocks: () => readonly Block[];
  readonly rowHeight: () => number;
  readonly drawing: () => { readonly connected: boolean };
  readonly jump: () => { readonly toLine: (index: number, line: Spot) => void };
}

/** Joins lines that moved with the place where they were, across the pages of a file. */
export interface MoveBands {
  /** Draws them where the lines are. It measures the drawn code, so call it after a draw. */
  readonly place: () => void;
}

interface Cell {
  readonly element: HTMLElement;
  readonly item: Mounted;
}

/** The drawn line numbers of one file that are part of a move. */
interface Drawn {
  readonly index: number;
  readonly item: Mounted;
  readonly room: Room;
  /** By their version and number. */
  readonly cells: Map<string, Cell>;
  readonly moves: Set<number>;
  /** Where its pages start, in the file and in the review. Only known once a line needs it. */
  plan?: {
    readonly starts: ReturnType<typeof countStarts>;
    readonly tops: ReadonlyMap<number, number>;
  };
}

interface End extends Extent {
  readonly side: Side;
  readonly line: number;
  readonly isViewed: boolean;
}

interface Label {
  readonly index: number;
  readonly at: Side;
  readonly top: number;
  readonly to: Spot;
}

const nameOf = (side: Side, line: number) => side + String(line);

const roomIn = (root: ShadowRoot, { element }: Mounted): Room | undefined => {
  const old = root.querySelector('[data-deletions]')?.getBoundingClientRect();
  const next = root.querySelector('[data-additions]')?.getBoundingClientRect();
  const { left, width } = element.getBoundingClientRect();

  return old && next && { start: old.right - left, end: next.left - left, width };
};

const noteCells = ({ cells, moves }: Drawn, item: Mounted, root: ShadowRoot) => {
  for (const element of root.querySelectorAll<HTMLElement>('[data-column-number][data-move]')) {
    const side = element.dataset.lineType === 'change-deletion' ? 'left' : 'right';

    cells.set(nameOf(side, Number(element.dataset.columnNumber)), { element, item });
    moves.add(Number(element.dataset.move));
  }
};

/** What is drawn of the files that have moved lines. */
const drawnFiles = (mounted: MountedBlocks) => {
  const files = new Map<number, Drawn>();

  for (const item of mounted.values()) {
    const { index, page, file, gap } = item.block;
    const isCode = page >= 0 && gap === undefined && (file.moves?.length ?? 0) > 0;
    const root = isCode ? drawnIn(mounted, page) : undefined;
    const room = root && roomIn(root, item);

    if (root && room) {
      const drawn = files.get(index) ?? {
        index,
        item,
        room,
        cells: new Map(),
        moves: new Set(),
      };

      files.set(index, drawn);
      noteCells(drawn, item, root);
    }
  }

  return Array.from(files.values());
};

/** Moves labels down that would lie on another one. */
export const apart = <One extends { readonly top: number }>(
  labels: readonly One[],
  height: number,
): readonly One[] => {
  const placed: One[] = [];

  for (const label of labels.toSorted((a, b) => a.top - b.top)) {
    const above = placed.at(-1)?.top ?? -Infinity;

    placed.push({ ...label, top: Math.max(label.top, above + height) });
  }

  return placed;
};

const labelsOf = ({ index, cells }: Drawn, old: End, next: End): Label[] =>
  [
    { at: old, to: next },
    { at: next, to: old },
  ].flatMap(({ at, to }) =>
    cells.has(nameOf(at.side, at.line))
      ? [{ index, at: at.side, top: at.top, to: { side: to.side, line: to.line } }]
      : [],
  );

/** A band, and what closes the hairline between it and its lines. */
const bandsOf = (move: number, old: End, next: End, { room }: Drawn) => {
  const { start, end } = room;
  const { down, back } = curvesOf(old, next, room);
  const other = move % 2 === 1 && { 'data-other-move': '' };

  const band = {
    class: 'moveBand',
    d: `M${start} ${old.top}${down}V${next.bottom}${back}Z`,
    'data-tip': `Moved from line ${old.line} to line ${next.line}, unchanged`,
    ...other,
  };

  if (old.isViewed && next.isViewed) {
    return [
      { ...band, 'data-viewed': '' },
      { class: 'bandEdges', d: `M${start} ${old.top}${down}M${end} ${next.bottom}${back}` },
    ];
  }

  // Clear of the outline of the current change at both ends.
  const joint = (x: number, { top, bottom }: End) => `M${x} ${top + 1}V${bottom - 1}`;
  const joints = joint(start, old) + joint(end, next);

  return [band, { class: 'moveJoint', d: joints, ...other }];
};

/** Lets the canvas say what the band under the pointer is, because a band that took the pointer would
    also take the press that starts a selection. */
export const watchBands = (
  { signal, node, canvas }: Pick<MoveContext, 'signal' | 'node' | 'canvas'>,
  layer: Pick<HTMLElement, 'querySelectorAll'>,
): void => {
  const tipAt = ({ clientX, clientY }: PointerEvent) => {
    const bands = Array.from(layer.querySelectorAll<SVGPathElement>('.moveBand'));

    const band = bands.findLast((path) => {
      const { left = 0, top = 0 } = path.ownerSVGElement?.getBoundingClientRect() ?? {};

      return path.isPointInFill(new DOMPoint(clientX - left, clientY - top));
    });

    return band?.dataset['tip'];
  };

  canvas.addEventListener(
    'pointermove',
    (event) => {
      const text = tipAt(event);

      if (text === undefined) {
        delete canvas.dataset.tip;
      } else {
        canvas.dataset.tipAt = 'pointer';
        setTip(canvas, text);
      }
    },
    { signal, passive: true },
  );

  // A scroll moves the band away from a pointer that rests.
  node.addEventListener(
    'scroll',
    () => {
      delete canvas.dataset.tip;
    },
    { signal, passive: true },
  );
};

export const moveBands = (context: MoveContext): MoveBands => {
  const { node, canvas, mounted, blocks, rowHeight, drawing, jump } = context;
  const layer = document.createElement('div');

  layer.className = 'moves';
  canvas.append(layer);
  watchBands(context, layer);

  let shown = '[]';

  const planOf = ({ index, item: { block } }: Drawn) => {
    const { first } = pagesIn(block.file, 'split');

    const pages = blocks().filter(
      ({ rows, gap, ...other }) => other.index === index && rows !== undefined && gap === undefined,
    );

    return {
      starts: countStarts(block.file, 'split'),
      tops: new Map(pages.map(({ page, top }) => [page - first, top])),
    };
  };

  /** Where a line is in the review. Until its page is drawn, that is a guess. */
  const extentOf = (drawn: Drawn, side: Side, line: number): Extent => {
    const cell = drawn.cells.get(nameOf(side, line));

    if (cell) {
      const shift = cell.item.block.top - cell.item.element.getBoundingClientRect().top;
      const { top, bottom } = cell.element.getBoundingClientRect();

      return { top: top + shift, bottom: bottom + shift };
    }

    drawn.plan ??= planOf(drawn);

    const { starts, tops } = drawn.plan;
    const version = side === 'left' ? 0 : 1;

    const part = Math.max(
      0,
      starts.findLastIndex((start) => start[version] <= line),
    );

    const rows = line - (starts[part]?.[version] ?? line);
    const top = (tops.get(part) ?? drawn.item.block.top) + rows * rowHeight();

    return { top, bottom: top + rowHeight() };
  };

  const endOf = (drawn: Drawn, side: Side, line: number, lines: number): End => {
    const last = line + lines - 1;

    const isViewed = [line, last].every(
      (number) =>
        drawn.cells.get(nameOf(side, number))?.element.hasAttribute('data-viewed') === true,
    );

    return {
      side,
      line,
      isViewed,
      top: extentOf(drawn, side, line).top,
      bottom: extentOf(drawn, side, last).bottom,
    };
  };

  const buttonOf = ({ index, at, top, to }: Label, { start, end }: Room) => {
    const button = document.createElement('button');
    const text = `${at === 'left' ? 'to' : 'from'} line ${to.line}`;

    button.type = 'button';
    button.className = 'moveLabel';
    button.dataset.at = at;
    button.textContent = text;
    button.setAttribute('aria-label', 'Moved ' + text);
    button.style.top = pixels(top);
    button.style.left = pixels(start);
    button.style.width = pixels(end - start);

    button.addEventListener('click', () => {
      // The button can go away, and the keys that scroll need the focus.
      node.focus({ preventScroll: true });
      jump().toLine(index, to);
    });

    return button;
  };

  /** Describes what to draw of a file, with the heights counted from a page that is drawn. */
  const describe = (drawn: Drawn) => {
    const { item, moves, room } = drawn;
    const origin = item.block.top;
    const bands: ReturnType<typeof bandsOf> = [];
    const labels: Label[] = [];

    const fromOrigin = (end: End): End => ({
      ...end,
      top: end.top - origin,
      bottom: end.bottom - origin,
    });

    for (const move of moves) {
      const [first, second, lines] = item.block.file.moves?.[move] ?? [0, 0, 0];
      const old = fromOrigin(endOf(drawn, 'left', first, lines));
      const next = fromOrigin(endOf(drawn, 'right', second, lines));
      const height = Math.max(old.bottom, next.bottom) - Math.min(old.top, next.top);

      // A band whose ends are never on screen together says nothing.
      if (height > node.clientHeight) {
        labels.push(...labelsOf(drawn, old, next));
      } else {
        bands.push(...bandsOf(move, old, next, drawn));
      }
    }

    return { top: item.top ?? 0, room, bands, labels: apart(labels, rowHeight()) };
  };

  const draw = ({ top, room, bands, labels }: ReturnType<typeof describe>) => {
    const page = document.createElement('div');
    const shapes = svg('svg', { class: 'moveBands', 'aria-hidden': 'true' });

    page.className = 'framedPage';
    page.style.top = pixels(top);
    const paths = bands.map((band) => svg('path', band));

    shapes.append(...paths);

    const buttons = labels.map((label) => buttonOf(label, room));

    page.append(shapes, ...buttons);

    return page;
  };

  return {
    place(): void {
      const drawn = drawing().connected ? drawnFiles(mounted) : [];
      const files = drawn.map(describe);
      const next = JSON.stringify(files);

      if (next !== shown) {
        shown = next;
        layer.replaceChildren(...files.map(draw));
        // The band under a pointer that rests can be gone.
        delete canvas.dataset.tip;
      }
    },
  };
};
