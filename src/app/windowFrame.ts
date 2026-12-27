import type { savedPlaces } from '../core/places.ts';

type SavedWindow = Parameters<ReturnType<typeof savedPlaces>['leaveWindow']>[0];

interface Area {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** What Electron tells about its window. */
interface ShownWindow {
  readonly isDestroyed: () => boolean;
  readonly isVisible: () => boolean;
  readonly isMinimized: () => boolean;
  readonly isFullScreen: () => boolean;
  readonly isMaximized: () => boolean;
  readonly getNormalBounds: () => Area;
}

const usual = { width: 1280, height: 840 };

/** Enough of the header to see it and to drag the window by it. */
const leastWidth = 200;
const leastHeight = 40;

const showsHeader = ({ x, y, width }: Area, screen: Area) => {
  const shown = Math.min(x + width, screen.x + screen.width) - Math.max(x, screen.x);
  const isLevel = y >= screen.y && y + leastHeight <= screen.y + screen.height;

  return isLevel && shown >= leastWidth;
};

/** Where to open the window: as it was left, unless no screen would show it there any more. */
export const frameOn = (
  saved: SavedWindow | undefined,
  screens: readonly Area[],
  /** Wayland places the window itself, and the position that it reports is made up. */
  choosesPosition: boolean,
): Partial<Area> & typeof usual => {
  // Nobody can use a window that is smaller, also when the file was changed by hand.
  if (!saved || saved.width < leastWidth || saved.height < leastHeight) {
    return usual;
  }

  const { x, y, width, height } = saved;

  if (!choosesPosition) {
    return { width, height };
  }

  return screens.some((screen) => showsHeader(saved, screen)) ? { x, y, width, height } : usual;
};

/** A move alone can already change the size that the system reports by this much. */
const rounding = 1;

const isClose = (one: number, other: number) => Math.abs(one - other) <= rounding;

const isSameSize = (one: Area, other: Area) =>
  isClose(one.width, other.width) && isClose(one.height, other.height);

/** Reads what to save of a window that just opened, now and later. */
export const frameOf = (
  window: ShownWindow,
  asked: Partial<Area>,
  startsMaximized: boolean,
  /** The screens at that moment, whole and without the bars of the system. */
  readScreens: () => readonly Area[],
): (() => SavedWindow) => {
  const opened = window.getNormalBounds();

  // The system can round what the app asked for, up each time. So keep the number that was asked
  // for until the reader changes it.
  const undoRounding = (now: Area): Area => ({
    x: now.x === opened.x ? (asked.x ?? now.x) : now.x,
    y: now.y === opened.y ? (asked.y ?? now.y) : now.y,
    width: isClose(now.width, opened.width) ? (asked.width ?? now.width) : now.width,
    height: isClose(now.height, opened.height) ? (asked.height ?? now.height) : now.height,
  });

  let kept: SavedWindow = { ...undoRounding(opened), isMaximized: startsMaximized };

  return () => {
    // A hidden one is not maximized yet. X11 tells the size of the screen for the other two.
    if (window.isDestroyed() || !window.isVisible()) {
      return kept;
    }

    if (window.isMinimized() || window.isFullScreen()) {
      return kept;
    }

    const isMaximized = window.isMaximized();
    const normal = window.getNormalBounds();
    // X11 can lose the state too, when the system minimizes the window or makes it full screen.
    const isFilling = readScreens().some((screen) => isSameSize(normal, screen));

    // The size to go back to cannot change now, but X11 can tell a wrong one.
    if (isMaximized || isFilling) {
      kept = { ...kept, isMaximized: isMaximized || kept.isMaximized };
    } else {
      kept = { ...undoRounding(normal), isMaximized };
    }

    return kept;
  };
};
