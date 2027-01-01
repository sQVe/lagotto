import { countLines } from '../../../core/lineRanges.ts';
import { pixels } from '../../../kit/style/rowHeights.ts';
import { blockKey } from '../layout/reviewLayout.ts';
import type { StopList } from '../layout/stopList.ts';
import type { Stop } from '../layout/stops.ts';
import type { MountedBlocks } from '../mounted.ts';
import { firstLineIn } from '../selection/painted.ts';
import { stillWithin } from '../selection/selection.ts';
import type { Selected } from '../selection/selection.ts';
import { commentButton, markButton, pickIn, showMark } from './partMarks.ts';
import type { PartMarks, PickedLines } from './partMarks.ts';
import { selectionIndex } from './selectionMenu.ts';
import type { StopDepths } from './stopDepths.ts';

type Place = Pick<PickedLines, 'first'>;

interface Context {
  readonly node: HTMLElement;
  readonly canvas: HTMLElement;
  readonly signal: AbortSignal;
  readonly mounted: MountedBlocks;
  readonly marks: Pick<PartMarks, 'endOf' | 'isViewed' | 'linesIn' | 'linesOf'>;
  readonly selected: () => readonly Selected[];
  /** The current change, when some of it is on screen. */
  readonly current: () => Stop | undefined;
  readonly stops: Pick<StopList, 'again'>;
  /** Where a comment on what is selected would start, or one on the current change. */
  readonly aboutHere: () => Promise<Place | undefined>;
  /** Remembers the name that was clicked or selected, and says whether there is one. */
  readonly noteName: () => boolean;
  readonly lineDepthOf: StopDepths['lineDepthOf'];
  readonly rowHeight: () => number;
  readonly scrollPosition: () => number;
  readonly physicalScrollTop: () => number;
  readonly presses: () => {
    /** Marks a change that was clicked, or without one what is selected. */
    readonly pressButton: (stop: Stop | undefined) => void;
  };
  readonly comment: () => void;
}

/**
 * The buttons beside the selected lines, or beside the current change after a click on its edge. They
 * mark that and comment on it.
 */
export interface SelectedButtons {
  /** Puts the buttons at the first selected line, or at the top of the screen when that is above it. */
  readonly place: () => void;
  readonly read: () => Promise<{
    readonly found: PickedLines | undefined;
    readonly about: Place | undefined;
    /** Whether nothing else was read since. */
    readonly isLatest: boolean;
  }>;
  /** Shows the buttons that fit what is selected now, or the change that was clicked. */
  readonly show: () => void;
  /** Shows the buttons for a change until the reader goes elsewhere. */
  readonly open: (stop: Stop) => void;
  /** Takes the buttons of a change away, and says whether there were any. */
  readonly leave: () => boolean;
}

/** How long another click can follow a double-click, in milliseconds. */
const clicksWithin = 500;

export const selectedButtons = ({
  node,
  canvas,
  signal,
  mounted,
  marks,
  selected,
  current,
  stops,
  aboutHere,
  noteName,
  lineDepthOf,
  rowHeight,
  scrollPosition,
  physicalScrollTop,
  presses,
  comment,
}: Context): SelectedButtons => {
  /** The change whose edge was clicked, as it was then. Marks can part it or join it with others. */
  let opened: Stop | undefined;

  const clickedStop = () => {
    const stop = opened && stops.again(opened);

    return stop && stop === current() ? stop : undefined;
  };

  const marking = markButton(() => {
    presses().pressButton(clickedStop());
    // The button goes away with the focus, and the keys that scroll need it.
    node.focus({ preventScroll: true });
  });

  const commenting = commentButton(comment);
  const buttons = document.createElement('div');

  buttons.className = 'partButtons';
  buttons.append(commenting, marking);

  let clicked = { x: 0, y: 0 };
  let ending: ReturnType<typeof setTimeout> | undefined;

  const takeClicks = () => {
    buttons.inert = false;
  };

  // A double-click can bring them up under the pointer, but a third click is meant for the code there.
  node.addEventListener(
    'click',
    (event) => {
      if (event.detail < 2 || event.composedPath().includes(buttons)) {
        return;
      }

      clicked = { x: event.clientX, y: event.clientY };
      buttons.inert = true;
      clearTimeout(ending);
      ending = setTimeout(takeClicks, clicksWithin);
    },
    { signal },
  );

  node.addEventListener(
    'pointermove',
    ({ clientX, clientY }) => {
      if (Math.hypot(clientX - clicked.x, clientY - clicked.y) > stillWithin) {
        takeClicks();
      }
    },
    { signal },
  );

  /** Only the latest read of the selected lines may update the button. */
  let asked = 0;
  let firstLine: PickedLines['first'] | undefined;

  const leave = () => {
    const had = opened !== undefined;

    opened = undefined;

    if (had) {
      asked++;
      firstLine = undefined;
      buttons.remove();
    }

    return had;
  };

  /** Where the buttons go, unless the reader has left the change that they were for. */
  const placeNow = () => {
    const stop = clickedStop();

    if (opened && !stop) {
      leave();
    }

    return stop ?? firstLine;
  };

  const selectedSide = () => {
    const [picked] = selected();

    return picked?.kind === 'code' ? picked.side : undefined;
  };

  const place = () => {
    const first = placeNow();

    if (!first) {
      return;
    }

    const item = mounted.get(blockKey(first.block));
    // The text of a document wraps, and its lines are as high as their style says.
    const line = item?.block.row && firstLineIn(item.element);
    const depth = line?.top ?? lineDepthOf(first, selectedSide());
    const height = line?.height ?? rowHeight();
    const middle = item?.top === undefined ? undefined : item.top + depth + height / 2;
    const isAbove = first.block.top < scrollPosition();

    // What is far below is not drawn, and has no place yet.
    buttons.hidden = middle === undefined && !isAbove;
    buttons.style.setProperty('--middle', pixels(middle ?? 0));
    buttons.style.setProperty('--screen-top', pixels(physicalScrollTop()));
  };

  const linesAt = async (stop: Stop): Promise<PickedLines | undefined> => {
    const lines = await marks.linesOf(stop);
    const last = marks.endOf(stop) ?? stop;

    return countLines(lines) > 0
      ? { picked: [pickIn(stop.block, lines)], first: stop, last }
      : undefined;
  };

  const read = async () => {
    const turn = ++asked;
    const now = selected();
    const stop = clickedStop();
    const isAny = now.length > 0 || stop !== undefined;
    // Without a place for a comment, the lines can still be marked.
    const commented = isAny ? aboutHere().catch(() => undefined) : undefined;
    const lines = stop ? linesAt(stop) : marks.linesIn(now);
    const [found, about] = await Promise.all([lines, commented]);

    return { found, about, isLatest: turn === asked && !signal.aborted };
  };

  const showPicked = (named: boolean, found?: PickedLines, about?: Place) => {
    const isViewed = found !== undefined && marks.isViewed(found.picked);
    const changed = isViewed ? 'viewed' : 'some';
    const viewing = found ? changed : 'none';

    const menu = selectionIndex({
      marked: viewing,
      commentable: about !== undefined,
      named,
    });

    // The selection can start above the first line that changed.
    firstLine = about?.first ?? found?.first;
    node.dataset.menuIndex = String(menu);

    marking.hidden = !found;
    commenting.hidden = !about;

    if (!firstLine) {
      buttons.remove();

      return;
    }

    const subject = opened ? 'change' : 'selected lines';

    showMark(marking, subject, isViewed);
    canvas.append(buttons);
    place();
  };

  const show = () => {
    if (selected().length > 0) {
      opened = undefined;
    }

    const turn = asked + 1;
    const named = noteName();
    const menu = { marked: 'none', commentable: false, named } as const;

    // A menu can open before the lines are read.
    node.dataset.menuIndex = String(selectionIndex(menu));

    read()
      .then(({ found, about, isLatest }) => {
        if (isLatest) {
          showPicked(named, found, about);
        }
      })
      .catch(() => {
        if (turn === asked) {
          showPicked(named);
        }
      });
  };

  const open = (stop: Stop) => {
    opened = stop;
    show();
  };

  return { place, read, show, open, leave };
};
