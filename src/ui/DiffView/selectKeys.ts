import type { Block } from './layout/reviewLayout.ts';
import type { CurrentStop } from './partMarks/currentStop.ts';
import type { PartMarks } from './partMarks/partMarks.ts';
import type { SelectedButtons } from './partMarks/selectedButtons.ts';
import type { Scroller } from './scroll/scroller.ts';
import type { CodeRange } from './selection/codeRange.ts';
import { watchEscape } from './selection/escapeKey.ts';
import type { Hunk } from './selection/picks.ts';
import type { Selection } from './selection/selection.ts';
import { elementAt, firstBelow } from './selection/stretching.ts';
import { isForField } from './spaceKey.ts';

interface Context {
  readonly root: HTMLElement;
  readonly node: HTMLElement;
  /** The header of the file, over the top of the code. */
  readonly dock: HTMLElement;
  /** Whether it is beside another diff, which then takes the keys when nothing has the focus. */
  readonly aside: boolean;
  readonly signal: AbortSignal;
  readonly selection: Selection;
  readonly rowHeight: () => number;
  readonly blocks: () => readonly Block[];
  readonly scroller: Pick<Scroller, 'seek' | 'viewHeight'>;
  readonly reading: Pick<CurrentStop, 'here'>;
  readonly marks: Pick<PartMarks, 'hunkOf'>;
  readonly buttons: Pick<SelectedButtons, 'leave'>;
  readonly escaped: () => void;
}

const directions = new Map([
  ['ArrowDown', 1],
  ['ArrowUp', -1],
]);

const directionOf = (event: KeyboardEvent) => {
  const isModified = event.ctrlKey || event.metaKey || event.altKey;

  return event.shiftKey && !isModified ? directions.get(event.key) : undefined;
};

const isNew = ({ side }: CodeRange) => side === 'right';

/** The lines of a change, those of the new version first. */
const linesIn = (hunk: Hunk | undefined): readonly CodeRange[] => {
  const ranges = hunk?.kind === 'code' ? hunk.ranges : [];

  return [...ranges.filter(isNew), ...ranges.filter((range) => !isNew(range))];
};

/**
 * Selects lines with Shift and an arrow. The first press takes the first line of the current change,
 * or the first one on screen when no change is there. Escape clears what is selected.
 */
export const watchSelecting = (context: Context): void => {
  const {
    root,
    node,
    dock,
    aside,
    signal,
    selection,
    rowHeight,
    blocks,
    scroller,
    reading,
    marks,
  } = context;

  /** The arrows pressed while the first line is still being read. */
  let waiting: number[] | undefined;

  watchEscape(context);

  /** Keeps the line that moved on screen, with one more before the edge. */
  const show = (line: ReturnType<Selection['stretch']>) => {
    const row = line && elementAt(node, line.side, line);

    if (!row) {
      const block = blocks().find(({ page, rows }) => page === line?.page && rows !== undefined);

      // The reader scrolled away from it. The next press goes on from there.
      if (block) {
        scroller.seek(block.top);
      }

      return;
    }

    const { top, bottom } = row.getBoundingClientRect();
    const start = dock.getBoundingClientRect().bottom + rowHeight();
    const end = node.getBoundingClientRect().top + scroller.viewHeight() - rowHeight();

    if (top < start) {
      node.scrollBy(0, top - start);
    } else if (bottom > end) {
      node.scrollBy(0, bottom - end);
    }
  };

  const start = async (presses: readonly number[]) => {
    const stop = reading.here();
    const lines = stop ? linesIn(await marks.hunkOf(stop)) : [];
    const visible = firstBelow(node, dock.getBoundingClientRect().bottom);
    const from = visible ? [...lines, visible] : lines;
    const isMeant = waiting === presses && !signal.aborted;

    // The reader can have selected something else meanwhile.
    if (isMeant && selection.selected().length === 0) {
      show(selection.selectLine(from));

      presses.forEach((direction) => {
        show(selection.stretch(direction));
      });
    }
  };

  const press = (direction: number) => {
    if (selection.selected().length > 0) {
      show(selection.stretch(direction));

      return;
    }

    if (waiting) {
      waiting.push(direction);

      return;
    }

    const presses: number[] = [];

    waiting = presses;

    const finish = () => {
      if (waiting === presses) {
        waiting = undefined;
      }
    };

    // A page that cannot load selects nothing.
    start(presses).then(finish).catch(finish);
  };

  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape') {
        waiting = undefined;
      }

      const direction = directionOf(event);
      const { target } = event;
      const isInside = target instanceof Node && root.contains(target);
      const isNowhere = target === document.body && !aside;
      const isHere = isInside || isNowhere;
      const isTaken = event.defaultPrevented || isForField(event);

      if (direction === undefined || !isHere || isTaken) {
        return;
      }

      event.preventDefault();
      press(direction);
    },
    { signal },
  );
};
