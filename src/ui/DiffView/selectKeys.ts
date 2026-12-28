import { longestWait } from '../../kit/keyboard/scrollKeys.ts';
import { commands } from '../commands.ts';
import type { Layout, Side } from './layout/place.ts';
import type { Block } from './layout/reviewLayout.ts';
import type { StopList } from './layout/stopList.ts';
import type { CurrentStop } from './partMarks/currentStop.ts';
import { firstLeft } from './partMarks/leftLines.ts';
import type { PartMarks } from './partMarks/partMarks.ts';
import type { SelectedButtons } from './partMarks/selectedButtons.ts';
import type { Scroller } from './scroll/scroller.ts';
import { watchEscape } from './selection/escapeKey.ts';
import type { LineOf } from './selection/rowRanges.ts';
import type { Selection } from './selection/selection.ts';
import { elementAt, firstBetween } from './selection/stretching.ts';
import { holds, isForField } from './spaceKey.ts';

interface Context {
  readonly root: HTMLElement;
  readonly node: HTMLElement;
  /** The header of the file, over the top of the code. */
  readonly dock: HTMLElement;
  /** Whether it is beside another diff, which then takes the keys when nothing has the focus. */
  readonly aside: boolean;
  readonly signal: AbortSignal;
  readonly selection: Selection;
  readonly layout: () => Layout;
  readonly rowHeight: () => number;
  readonly blocks: () => readonly Block[];
  readonly scroller: Pick<Scroller, 'seek' | 'viewHeight'>;
  readonly reading: Pick<CurrentStop, 'here' | 'now'>;
  readonly stops: Pick<StopList, 'at' | 'numberOf'>;
  readonly marks: Pick<PartMarks, 'changeAt' | 'changedIn'>;
  /** Makes a change the current one without going there. */
  readonly pick: (index: number, change: number, go: false) => void;
  readonly buttons: Pick<SelectedButtons, 'leave'>;
  readonly report: { readonly escaped: () => void };
}

/** Selects lines without the pointer. */
export interface LineSelecting {
  /** Selects the first line that is left of the current change, or lets go of selected lines. */
  readonly toggle: () => void;
  /** Whether that line is still being read. */
  readonly isStarting: () => boolean;
  /** Goes on to a line after a mark, with room to read on below it, and lets go of lines that grew. */
  readonly goOn: (line: LineOf) => void;
}

/** What a key does with the selected lines. */
type Action = () => void;

/** The rows above a line that the reader goes on to near the end of the screen. */
const rowsAbove = 3;

const directions = new Map([
  ['ArrowDown', 1],
  [commands.nextChange.key, 1],
  ['PageDown', 1],
  ['ArrowUp', -1],
  [commands.previousChange.key, -1],
  ['PageUp', -1],
]);

const sides = new Map<string, Side>([
  ['ArrowLeft', 'left'],
  [commands.areaLeft.key, 'left'],
  ['ArrowRight', 'right'],
  [commands.areaRight.key, 'right'],
]);

const isLetter = (key: string) => key.length === 1;

const firstLetters = new Set<string>([commands.start.key, commands.center.key]);

/** Says whether a letter follows one that starts a command of two letters. It then means nothing here. */
const secondLetters = () => {
  let first = -Infinity;

  return (event: KeyboardEvent) => {
    const { key, timeStamp, repeat } = event;

    // Shift comes before the letter that it is for, so it ends nothing.
    if (repeat || key === 'Shift') {
      return false;
    }

    const isModified = event.ctrlKey || event.metaKey || event.altKey;
    const isPlain = !isModified && !event.shiftKey;
    const isSecond = isLetter(key) && timeStamp - first <= longestWait;
    // With Caps Lock on, the letter is a capital without Shift.
    const isFirst = isPlain && !isSecond && firstLetters.has(key.toLowerCase());

    first = isFirst ? timeStamp : -Infinity;

    return isSecond;
  };
};

/**
 * Selects lines with the keyboard. V or Shift with an arrow takes the first line that is left of the
 * current change, or the first one on screen when no change is there. From then on, the keys that go
 * from change to change go from line to line, until V or Escape clears what is selected. After
 * Shift+V, or once one of them was pressed with Shift, they add lines instead.
 */
export const watchSelecting = (context: Context): LineSelecting => {
  const { root, node, dock, aside, signal, selection, layout, rowHeight } = context;
  const { blocks, scroller, reading, stops, marks, pick } = context;
  const isSecond = secondLetters();

  /** What was pressed while the first line is still being read. */
  let waiting: Action[] | undefined;

  /** Whether the lines that J and K add to are still what is selected. */
  let growing: (() => boolean) | undefined;
  const isGrowing = () => growing?.() === true;

  watchEscape({ ...context, escaped: context.report.escaped });

  /** Where lines are on screen, between the header of the file and the end of the diff. */
  const screenNow = () =>
    [
      dock.getBoundingClientRect().bottom,
      node.getBoundingClientRect().top + scroller.viewHeight(),
    ] as const;

  /** Keeps a line on screen, with one more before the edge, or with room below it. */
  const show = (line: LineOf | undefined, hasRoom = false) => {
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
    const [start, end] = screenNow();
    const isLow = bottom > end - rowHeight() * (hasRoom ? rowsAbove : 1);

    if (top < start + rowHeight()) {
      node.scrollBy(0, top - start - rowHeight());
    } else if (isLow) {
      const distance = hasRoom ? top - start - rowsAbove * rowHeight() : bottom - end + rowHeight();

      node.scrollBy(0, distance);
    }
  };

  /** Makes the change of a line the current one, so that Escape leaves the reader there. */
  const follow = (line: LineOf | undefined) => {
    const place = line && marks.changeAt(line);
    const stop = place && stops.at(place);

    if (stop && stop !== reading.now()) {
      pick(stop.block.index, stops.numberOf(stop), false);
    }
  };

  const goTo = (line: LineOf | undefined) => {
    show(line);
    follow(line);
  };

  const begin = async (actions: readonly Action[]) => {
    const stop = reading.here();

    // A change in a rendered document has no lines, and one of another file would be a surprise.
    const line = stop
      ? firstLeft(await marks.changedIn(stop), layout())
      : firstBetween(node, ...screenNow());

    // The reader can have selected something else meanwhile.
    const isAwaited = waiting === actions && selection.selected().length === 0;

    const selected = line && isAwaited && !signal.aborted ? selection.selectLine(line) : undefined;

    // Nothing is selected during a drag.
    if (selected) {
      goTo(selected);

      actions.forEach((act) => {
        act();
      });
    }
  };

  const startWith = (actions: Action[]) => {
    waiting = actions;

    const finish = () => {
      if (waiting === actions) {
        waiting = undefined;
      }
    };

    // A page that cannot load selects nothing.
    begin(actions).then(finish).catch(finish);
  };

  /** Does something with the selected lines, once there are any. */
  const act = (action: Action) => {
    if (waiting) {
      waiting.push(action);
    } else {
      action();
    }
  };

  const toggle = () => {
    // The arrows go from line to line only while the diff has the focus.
    node.focus({ preventScroll: true });

    if (waiting || selection.hasLines()) {
      waiting = undefined;
      selection.clear();

      return;
    }

    if (selection.takeLines()) {
      return;
    }

    // Text or blocks of a rendered document have no lines to go on from.
    selection.clear();
    startWith([]);
  };

  const grow = () => {
    growing = selection.hold();
  };

  /** Lets the lines grow from where the reader is, or lets go of them when they do already. */
  const toggleGrowing = () => {
    node.focus({ preventScroll: true });

    if (waiting?.includes(grow) === true || isGrowing()) {
      waiting = undefined;
      selection.clear();
    } else if (waiting || selection.takeLines()) {
      act(grow);
    } else {
      selection.clear();
      startWith([grow]);
    }
  };

  /** Changes the selected lines, which then go on growing if they did. */
  const change = (move: () => LineOf | undefined) => {
    const isStillGrowing = isGrowing();

    goTo(move());

    if (isStillGrowing) {
      growing = selection.hold();
    }
  };

  /** Starts with the first line, or adds a line to what is selected other than whole lines. */
  const stretch = (direction: number) => {
    if (selection.selected().length === 0) {
      startWith([grow]);

      return;
    }

    goTo(selection.stretch(direction));

    // Characters on the last line and rendered blocks stay as they are.
    if (selection.hasLines()) {
      grow();
    }
  };

  /** What a key does while whole lines are selected. */
  const lineAction = (key: string, shifted: boolean): Action | undefined => {
    const direction = directions.get(key);
    const side = shifted ? undefined : sides.get(key);

    if (side !== undefined && layout() === 'split') {
      return () => {
        change(() => selection.cross(side));
      };
    }

    if (direction === undefined) {
      return undefined;
    }

    if (!key.startsWith('Page')) {
      return () => {
        const move = isGrowing() ? selection.stretch : selection.step;

        change(() => move(direction));
      };
    }

    return shifted
      ? () => {
          change(() => {
            selection.stretchTo(direction, ...screenNow());

            return undefined;
          });
        }
      : undefined;
  };

  const actionOf = (
    key: string,
    { shiftKey: shifted, repeat }: KeyboardEvent,
  ): Action | undefined => {
    const direction = key.startsWith('Arrow') ? directions.get(key) : undefined;

    if (key === commands.selectLines.key) {
      return () => {
        // Held down, it would select and let go in turns.
        if (!repeat) {
          (shifted ? toggleGrowing : toggle)();
        }
      };
    }

    if (waiting === undefined && !selection.hasLines()) {
      return shifted && direction !== undefined
        ? () => {
            stretch(direction);
          }
        : undefined;
    }

    const action = lineAction(key, shifted);

    return (
      action &&
      (() => {
        if (shifted) {
          act(grow);
        }

        act(action);
      })
    );
  };

  /** Letters also come from the file list, but never from the area beside the main diff. */
  const isHere = (event: KeyboardEvent, key: string) => {
    const { target } = event;
    const isInside = target instanceof Node && root.contains(target);
    const isFree = isLetter(key) ? !holds(event, '.beside') : target === document.body;
    const isElsewhere = isFree && !aside;

    return isInside || isElsewhere;
  };

  // A click is a later wish than the V before it, also when it selects nothing.
  document.addEventListener(
    'pointerdown',
    () => {
      waiting = undefined;
    },
    { signal, capture: true },
  );

  // Before the keys of the whole review, for which the same letters mean something else.
  document.addEventListener(
    'keydown',
    (event) => {
      const key = isLetter(event.key) ? event.key.toLowerCase() : event.key;
      const isModified = event.ctrlKey || event.metaKey || event.altKey;
      const isAfterFirst = isSecond(event);
      const isTaken = event.defaultPrevented || event.isComposing || isForField(event);
      const isOurs = !isAfterFirst && !isTaken && isHere(event, key);

      if (key === 'Escape') {
        waiting = undefined;
      }

      if (isModified || !isOurs) {
        return;
      }

      const action = actionOf(key, event);

      if (action) {
        event.preventDefault();
        event.stopPropagation();
        action();
      }
    },
    { signal, capture: true },
  );

  return {
    toggle,
    isStarting: () => waiting !== undefined,
    goOn(line): void {
      if (isGrowing()) {
        selection.clear();
        show(line, true);
      } else {
        show(selection.selectLine(line), true);
      }
    },
  };
};
