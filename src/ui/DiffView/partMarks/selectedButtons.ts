import { pixels } from '../../../kit/style/rowHeights.ts';
import { blockKey } from '../layout/reviewLayout.ts';
import type { Stop } from '../layout/stops.ts';
import type { MountedBlocks } from '../mounted.ts';
import { firstLineIn } from '../selection/painted.ts';
import { stillWithin } from '../selection/selection.ts';
import type { Selected } from '../selection/selection.ts';
import { commentButton, markButton, showMark } from './partMarks.ts';
import type { PartMarks, PickedLines } from './partMarks.ts';
import { selectionIndex } from './selectionMenu.ts';

type Place = Pick<PickedLines, 'first'>;

interface Context {
  readonly node: HTMLElement;
  readonly canvas: HTMLElement;
  readonly signal: AbortSignal;
  readonly mounted: MountedBlocks;
  readonly marks: Pick<PartMarks, 'isViewed' | 'linesIn'>;
  readonly selected: () => readonly Selected[];
  /** Where a comment on what is selected would start. */
  readonly aboutSelected: () => Promise<Place | undefined>;
  /** Remembers the name that was clicked or selected, and says whether there is one. */
  readonly noteName: () => boolean;
  readonly depthOf: (place: Pick<Stop, 'block' | 'row'>) => number;
  readonly rowHeight: () => number;
  readonly scrollPosition: () => number;
  readonly physicalScrollTop: () => number;
  readonly mark: () => void;
  readonly comment: () => void;
}

/** The buttons beside the selected lines, which mark them and comment on them. */
export interface SelectedButtons {
  /** Puts the buttons at the first selected line, or at the top of the screen when that is above it. */
  readonly place: () => void;
  readonly read: () => Promise<{
    readonly found: PickedLines | undefined;
    readonly about: Place | undefined;
    /** Whether nothing else was read since. */
    readonly isLatest: boolean;
  }>;
  /** Shows the buttons that fit what is selected now. */
  readonly show: () => void;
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
  aboutSelected,
  noteName,
  depthOf,
  rowHeight,
  scrollPosition,
  physicalScrollTop,
  mark,
  comment,
}: Context): SelectedButtons => {
  const marking = markButton(() => {
    mark();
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

  const place = () => {
    const first = firstLine;

    if (!first) {
      return;
    }

    const item = mounted.get(blockKey(first.block));
    // The text of a document wraps, and its lines are as high as their style says.
    const line = item?.block.row && firstLineIn(item.element);
    const depth = line?.top ?? depthOf(first);
    const height = line?.height ?? rowHeight();
    const middle = item?.top === undefined ? undefined : item.top + depth + height / 2;
    const isAbove = first.block.top < scrollPosition();

    // What is far below is not drawn, and has no place yet.
    buttons.hidden = middle === undefined && !isAbove;
    buttons.style.setProperty('--middle', pixels(middle ?? 0));
    buttons.style.setProperty('--screen-top', pixels(physicalScrollTop()));
  };

  const read = async () => {
    const turn = ++asked;
    const now = selected();
    // Without a place for a comment, the lines can still be marked.
    const commented = aboutSelected().catch(() => undefined);
    const [found, about] = await Promise.all([marks.linesIn(now), commented]);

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

    showMark(marking, isViewed);
    canvas.append(buttons);
    place();
  };

  const show = () => {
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

  return { place, read, show };
};
