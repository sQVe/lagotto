import { iconElement } from '../icons/iconElement.ts';
import { fileAfter, findTarget, ownSlot, shiftOf } from './dropPlace.ts';
import type { Dragged, DropRow, DropTarget } from './dropPlace.ts';

/** A list that files can be dropped in, also while it has none. */
interface DropList {
  readonly section: string;
  /** What the row in hand says over it. */
  readonly label: string;
  readonly icon: string;
  /** Whether the reader sorts it by hand. */
  readonly sorted: boolean;
}

/** What the reader picked up. */
interface Carried {
  readonly files: readonly number[];
  /** The rows that move, of which the first is the one below the pointer. */
  readonly paths: readonly string[];
  /** The list that they are all in. */
  readonly from: string | undefined;
}

interface Dragging {
  readonly node: HTMLElement;
  readonly shadow: ShadowRoot;
  readonly rowHeight: number;
  readonly rows: () => readonly DropRow[];
  readonly lists: () => readonly DropList[];
  readonly pickUp: (path: string) => Carried | undefined;
  /** How many files a drop in a list would put there. */
  readonly countTaken: (section: string, files: readonly number[]) => number;
  readonly drop: (files: readonly number[], section: string, before?: string) => void;
  /** The row that shows a file, which can be a closed folder around it. */
  readonly rowOf: (file: number) => string | undefined;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

/** Stands in for the heading of a list that is out of sight or has no files yet. */
interface Bar {
  readonly section: string;
  readonly element: HTMLElement;
  /** Whether a drop there does something. */
  readonly takes: boolean;
}

interface Drag {
  readonly carried: Carried;
  readonly dragged: Dragged;
  readonly places: ReadonlyMap<string, number>;
  readonly lists: readonly DropList[];
  readonly ghost: HTMLElement;
  readonly goal: HTMLElement;
  readonly shield: HTMLElement;
  readonly bars: readonly Bar[];
  /** How far below the top of the row the pointer took it. */
  readonly held: number;
  /** Where on screen it was taken. */
  readonly from: number;
  point: Point;
  target: DropTarget | undefined;
  /** The open place in the sorted list. It stays open, so nothing slides away below the pointer. */
  open: number | undefined;
  /** How far the list was scrolled in the last frame, and when that was. */
  scrolled: number;
  time: number;
  /** Whether the target is a bar, which has no places. */
  isBar: boolean;
  /** Whether it was dropped, and the rows do not show the new order yet. */
  isWaiting: boolean;
}

const minDistance = 6;
const slide = { duration: 150, easing: 'ease-out' };
/** Not `transform`, which would draw each row on a layer of its own and show the seams between them. */
const slideStyle = `margin-top ${slide.duration}ms ${slide.easing}`;
const scrollEdge = 64;
/** In a low window, some of the list between the edges has to hold still. */
const edgeShare = 0.25;
const goalIcon = '12';
/** In pixels per millisecond. */
const fastestScroll = 0.72;
const longestFrame = 50;
/** Heights on screen are not always whole pixels. */
const sliver = 0.02;
const half = 0.5;
/** How far outside the lists the pointer has to be to let a file go where it was. */
const awayDistance = 48;

/** How long the row in hand waits for the new order, which a drop that changes nothing has not. */
const longestWait = 300;

const rowSelector = '[data-item-path]:not([data-file-tree-sticky-row="true"])';

/** Whether a row is a folder with another row in it. */
const holds = (folder: string, path: string) =>
  folder.endsWith('/') && folder !== path && path.startsWith(folder);

const isShown = (element: HTMLElement) => !element.hasAttribute('hidden');

const isStill = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const makeGhost = (row: HTMLElement, count: number) => {
  const ghost = document.createElement('div');
  const copy = document.importNode(row, true);
  const place = row.getBoundingClientRect();
  const goal = document.createElement('span');

  for (const name of ['id', 'role', 'data-item-path', 'data-tip', 'data-menu', 'data-pointed']) {
    copy.removeAttribute(name);
  }

  copy.removeAttribute('data-item-selected');
  copy.style.translate = 'none';

  ghost.dataset['ghost'] = '';
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  ghost.style.left = place.left + 'px';
  ghost.style.width = place.width + 'px';
  goal.dataset['goal'] = '';
  ghost.append(copy);

  if (count > 1) {
    const badge = document.createElement('span');

    badge.dataset['count'] = '';
    badge.textContent = String(count);
    ghost.append(badge);
  }

  ghost.append(goal);

  return { ghost, goal };
};

const makeBar = (section: string, takes: boolean, isMissing: boolean): Bar => {
  const element = document.createElement('div');

  element.className = 'dropBar';
  element.textContent = section;
  element.hidden = true;
  element.toggleAttribute('data-missing', isMissing);

  return { section, element, takes };
};

const suppressClick = (event: Event) => {
  event.stopPropagation();
  event.preventDefault();
};

/** Lets the reader drag rows of the tree to another list, or to another place in a sorted one. */
export const dragging = ({
  node,
  shadow,
  rowHeight,
  rows,
  lists,
  pickUp,
  countTaken,
  drop,
  rowOf,
}: Dragging): {
  isLanding: () => boolean;
  settle: () => void;
  arrive: () => void;
  close: () => void;
} => {
  let pressed: { readonly path: string; readonly at: Point } | undefined;
  let drag: Drag | undefined;
  let listening = new AbortController();
  let frame = 0;
  let waiting: ReturnType<typeof setTimeout> | undefined;
  /** What stays on screen between a drop and the new order. */
  let landed: Drag | undefined;
  /** Where the rows were on screen before the new order. */
  let tops: ReadonlyMap<string, number> = new Map();

  const scroller = () => shadow.querySelector<HTMLElement>('[data-file-tree-virtualized-scroll]');

  const drawnRows = () => Array.from(shadow.querySelectorAll<HTMLElement>(rowSelector));

  /** How far the list is down now, for a heading above it. */
  const roomAbove = () => Number.parseFloat(getComputedStyle(node).paddingTop);

  const setRoom = (above: number, below: number) => {
    node.style.paddingTop = above === 0 ? '' : above * rowHeight + 'px';
    node.style.paddingBottom = below === 0 ? '' : below * rowHeight + 'px';
  };

  const isMissing = ({ places }: Drag, section: string) => !places.has(section + '/');

  /** How many rows the list makes room for above it. A list that takes a file there opens a place. */
  const rowsAbove = (now: Drag) => {
    const { sorted } = now.dragged;

    if (!now.bars.some(({ section }) => section === sorted) || !isMissing(now, sorted)) {
      return 0;
    }

    return now.target?.section === sorted ? 2 : 1;
  };

  /** The list without files that belongs between two others, and the row that it goes before. */
  const findBetween = ({ bars, lists: all, places, dragged }: Drag) => {
    for (const bar of bars) {
      const { section } = bar;
      const later = all.slice(all.findIndex((list) => list.section === section) + 1);

      const at = later
        .map((list) => places.get(list.section + '/'))
        .find((row) => row !== undefined);

      if (section !== dragged.sorted && !places.has(section + '/') && at !== undefined) {
        return { bar, at };
      }
    }

    return undefined;
  };

  /** By how many rows a row is away from its place. */
  const shiftNow = (now: Drag, place: number) => {
    const { dragged, open, target, isBar } = now;
    const between = findBetween(now);
    const shift = shiftOf(dragged, open, place);

    if (!between || place < between.at) {
      return shift;
    }

    return shift + (isBar && target?.section === between.bar.section ? 2 : 1);
  };

  const isOpenBar = ({ isBar, target }: Drag, section: string) =>
    isBar && target?.section === section;

  /** How many rows headings take, with the place that is open below one. */
  const rowsOf = (now: Drag, bars: readonly Bar[]) =>
    bars.length + (bars.some(({ section }) => isOpenBar(now, section)) ? 1 : 0);

  /** The list whose heading the tree sticks to the top. */
  const stuckSection = () => {
    const row = shadow.querySelector<HTMLElement>('[data-file-tree-sticky-row="true"]');

    return row?.dataset['itemPath']?.split('/')[0];
  };

  /** Shows the headings of lists that have no files as a part of the list, so they cover nothing. */
  const openRoom = (now: Drag) => {
    const { sorted } = now.dragged;
    const between = findBetween(now)?.bar;

    const below = now.bars.filter(
      (bar) => bar.section !== sorted && bar !== between && isMissing(now, bar.section),
    );

    const isOpen = now.isBar && below.some(({ section }) => section === now.target?.section);

    const place = isOpen ? 1 : 0;

    setRoom(rowsAbove(now), below.length + place);
  };

  const closeRoom = () => {
    setRoom(0, 0);
  };

  /** The new list takes the room above, so the rows below it stay where they are. */
  const fillRoom = () => {
    node.style.transition = 'none';
    closeRoom();
    // The style has to apply before the transition is back.
    roomAbove();
    node.style.transition = '';
  };

  /** How many rows from the top of the list a height on screen is. */
  const rowAt = (y: number) => {
    const list = scroller();
    const top = list?.getBoundingClientRect().top ?? 0;

    return (y - top + (list?.scrollTop ?? 0)) / rowHeight;
  };

  const lift = (row: HTMLElement, { dragged, carried }: Drag) => {
    const path = row.dataset['itemPath'] ?? '';

    const isInside = carried.paths.some((other) => holds(other, path));
    const isCarried = isInside || carried.paths.includes(path);

    if (isCarried) {
      row.dataset['lifted'] = dragged.gone === undefined ? 'several' : 'alone';
    } else {
      delete row.dataset['lifted'];
    }
  };

  const makeRoom = (now: Drag) => {
    const { places } = now;
    const transition = isStill() ? '' : slideStyle;

    for (const row of drawnRows()) {
      const path = row.dataset['itemPath'] ?? '';
      const place = places.get(path);
      const shift = place === undefined ? 0 : shiftNow(now, place);

      row.style.transition = transition;
      row.style.marginTop = shift === 0 ? '' : shift * rowHeight + 'px';

      lift(row, now);
    }
  };

  /** The list that a drop would move files to, or nothing over the one that they are in. */
  const goalOf = ({ carried, target, lists: all }: Drag) =>
    all.find(({ section }) => section === target?.section && section !== carried.from);

  /** Says on the row in hand what letting go does, unless it stays in its list. */
  const describeGoal = ({ ghost, goal: badge }: Drag, goal: DropList | undefined) => {
    ghost.toggleAttribute('data-leaving', goal !== undefined);

    if (goal && badge.textContent !== goal.label) {
      const icon = iconElement(goal.icon);

      icon.setAttribute('width', goalIcon);
      icon.setAttribute('height', goalIcon);
      const label = document.createElement('span');

      label.textContent = goal.label;
      badge.replaceChildren(icon, label);
    }
  };

  const markTarget = (now: Drag) => {
    const { target, bars, isBar } = now;
    const lit = isBar || !target ? undefined : target.section + '/';

    describeGoal(now, goalOf(now));

    for (const { section, element } of bars) {
      const isOver = isBar && section === target?.section;

      element.toggleAttribute('data-over', isOver);
    }

    for (const heading of shadow.querySelectorAll<HTMLElement>('[data-heading]')) {
      heading.toggleAttribute('data-drop', heading.dataset['itemPath'] === lit);
    }
  };

  const isAway = ({ point }: Drag) => {
    const { left, right, top, bottom } = node.getBoundingClientRect();
    const across = Math.max(left - point.x, point.x - right);
    const down = Math.max(top - point.y, point.y - bottom);

    return Math.max(across, down) > awayDistance;
  };

  /** Whether the row in hand is over a list above that has no files, with its open place. */
  const isOverMissing = (now: Drag) => {
    const { top } = node.getBoundingClientRect();
    const center = now.point.y - now.held + rowHeight * half;

    return center < top + (rowsAbove(now) + half) * rowHeight;
  };

  const barAt = (now: Drag) => {
    const { bars, point, from, dragged } = now;

    // A heading can appear right over the row that the reader takes.
    if (Math.abs(point.y - from) < rowHeight) {
      return undefined;
    }

    const seen = bars.filter(({ element }) => isShown(element));

    return seen.find(({ section, element }, place) => {
      if (section === dragged.sorted && isMissing(now, section)) {
        return isOverMissing(now);
      }

      const { top, bottom } = element.getBoundingClientRect();
      const { edge } = element.dataset;
      // Past the first or the last heading, there is nothing else to drop in.
      const isFirst = edge === 'top' && place === 0;
      const isLast = edge !== 'top' && section === bars.at(-1)?.section;
      const isBelowTop = isFirst || point.y >= top;
      const isAboveBottom = isLast || point.y <= bottom;

      return isBelowTop && isAboveBottom;
    });
  };

  const targetAt = (now: Drag, bar: Bar | undefined) => {
    // The list goes down as the drag starts, and the pointer is then over another row.
    const isSteady = Math.abs(now.point.y - now.from) < rowHeight;
    const isStart = isSteady && rowsAbove(now) > 0;

    if (isAway(now) || isStart) {
      return undefined;
    }

    if (bar) {
      return { section: bar.section };
    }

    const top = rowAt(now.point.y) - now.held / rowHeight;

    return findTarget(now.dragged, top, now.open);
  };

  /** The height on screen of the row in hand. It stays in the list, below the heading at the top. */
  const hangAt = ({ point, held }: Drag) => {
    const { top, bottom } = node.getBoundingClientRect();

    return Math.max(top + rowHeight, Math.min(bottom - rowHeight, point.y - held));
  };

  const look = (now: Drag) => {
    const bar = isAway(now) ? undefined : barAt(now);
    const found = targetAt(now, bar);
    const { files } = now.carried;
    const taken = countTaken(found?.section ?? '', files);
    const isTaken = found?.slot !== undefined || taken > 0;
    const badge = now.ghost.querySelector('[data-count]');

    now.isBar = bar !== undefined;
    now.target = isTaken ? found : undefined;
    now.open = isAway(now) ? ownSlot(now.dragged) : (found?.slot ?? now.open);

    if (badge) {
      const count = isTaken ? taken : files.length;

      badge.textContent = String(count);
    }

    now.ghost.style.transform = `translateY(${hangAt(now)}px)`;
    openRoom(now);
    makeRoom(now);
    markTarget(now);
  };

  /** How many rows from the top the heading of a list belongs, as far as the list is scrolled. */
  const naturalTop = (now: Drag, section: string) => {
    const { dragged, open, places, bars } = now;
    const place = places.get(section + '/');
    const from = rowsAbove(now) - (scroller()?.scrollTop ?? 0) / rowHeight;

    if (place !== undefined) {
      return from + place + shiftNow(now, place);
    }

    if (section === dragged.sorted) {
      return 0;
    }

    const between = findBetween(now);

    if (between?.bar.section === section) {
      return from + between.at + shiftOf(dragged, open, between.at);
    }

    const count = dragged.rows.length;
    const own = bars.findIndex((bar) => bar.section === section);

    const before = bars
      .slice(0, own)
      .filter((bar) => bar !== between?.bar && bar.section !== dragged.sorted)
      .filter((bar) => isMissing(now, bar.section));

    return from + count + shiftNow(now, count) + rowsOf(now, before);
  };

  /** Where a heading goes, so that it stays in sight between the ones above and below it. */
  const placeOf = (now: Drag, bar: Bar) => {
    const place = now.bars.indexOf(bar);
    const above = now.bars.slice(0, place);
    const missing = above.filter(({ section }) => isMissing(now, section));
    const highest = above.length - missing.length + rowsOf(now, missing);
    const below = now.bars.slice(place).filter(({ takes }) => takes);
    const lowest = node.clientHeight / rowHeight - rowsOf(now, below);
    const natural = naturalTop(now, bar.section);

    if (natural < highest - sliver) {
      return { bar, top: highest, edge: 'top' };
    }

    return bar.takes && natural > lowest + sliver
      ? { bar, top: Math.max(highest, lowest), edge: 'bottom' }
      : { bar, top: natural, edge: '' };
  };

  const drawBar = (now: Drag, { bar, top, edge }: ReturnType<typeof placeOf>, isDrawn: boolean) => {
    const { section, element } = bar;
    const isEmpty = isMissing(now, section);
    const hasRoom = isEmpty || edge !== 'top';

    element.hidden = isDrawn && !isEmpty;
    element.dataset['edge'] = section === now.dragged.sorted ? 'top' : edge;
    element.toggleAttribute('data-open', hasRoom && isOpenBar(now, section));
    element.style.top = top * rowHeight + 'px';
  };

  /** Keeps the heading of each list in sight, and in order, also of one that has no files. */
  const placeBars = (now: Drag) => {
    const placed = now.bars.map((bar) => placeOf(now, bar));
    const last = placed.findLast(({ edge }) => edge === 'top');
    const scrolled = scroller()?.scrollTop ?? 0;
    const stuck = stuckSection();
    const isStuck = stuck === last?.bar.section;
    const passed = last ? last.top - rowsAbove(now) : 0;

    // The tree sticks the headings of folders below the last heading, but only turns to
    // the next list once it is all the way up.
    node.style.setProperty('--tree-passed', passed * rowHeight + 'px');
    shadow.host.toggleAttribute('data-ahead', last !== undefined && !isStuck);

    for (const place of placed) {
      const isTreeStuck = isStuck && place === last;

      drawBar(now, place, place.edge === '' || isTreeStuck);
      // Sliding is for headings that make room. With the list, they have to keep up.
      place.bar.element.style.transition = scrolled === now.scrolled ? '' : 'none';
    }

    now.scrolled = scrolled;
  };

  const scrollSpeed = ({ point, bars }: Drag) => {
    const list = scroller();

    if (!list) {
      return 0;
    }

    const place = list.getBoundingClientRect();
    const shownBars = bars.filter(({ element }) => isShown(element));
    const heights = shownBars.map(({ element }) => element.getBoundingClientRect());
    const middle = place.top + place.height / 2;
    const ends = heights.filter((bar) => bar.top < middle).map((bar) => bar.bottom);
    const starts = heights.filter((bar) => bar.top >= middle).map((bar) => bar.top);
    const top = Math.max(place.top, ...ends);
    const bottom = Math.min(place.bottom, ...starts);
    const reach = Math.max(1, Math.min(scrollEdge, (bottom - top) * edgeShare));
    const above = top + reach - point.y;
    const below = point.y - (bottom - reach);
    const near = Math.max(above, below, 0) / reach;

    return Math.sign(below - above) * Math.min(1, near) * fastestScroll;
  };

  const step = (time: number) => {
    if (!drag) {
      return;
    }

    const isOverList = barAt(drag) === undefined && !isAway(drag);
    const speed = isOverList ? scrollSpeed(drag) : 0;

    if (speed !== 0) {
      scroller()?.scrollBy(0, speed * Math.min(longestFrame, time - drag.time));
    }

    drag.time = time;

    placeBars(drag);
    look(drag);
    frame = requestAnimationFrame(step);
  };

  const rowAtPath = (path: string | undefined) =>
    drawnRows().find((row) => row.dataset['itemPath'] === path);

  const start = ({ path, at }: NonNullable<typeof pressed>) => {
    const carried = pickUp(path);
    // The rows can have changed since the press.
    const row = rowAtPath(path);

    if (!carried || !row) {
      return;
    }

    const listed = rows();
    const places = new Map(listed.map((other, place) => [other.path, place]));
    const all = lists();
    const { ghost, goal } = makeGhost(row, carried.files.length);
    const sorted = all.find((list) => list.sorted)?.section ?? '';
    // An open folder leaves the row of its file behind.
    const isOpenFolder = listed.some((other) => holds(path, other.path));
    const isSingle = carried.paths.length === 1 && carried.files.length === 1 && !isOpenFolder;
    const own = isSingle ? places.get(path) : undefined;
    const shield = document.createElement('div');

    const bars = all.flatMap(({ section }) => {
      const takes = countTaken(section, carried.files) > 0;
      const isEmpty = !places.has(section + '/');

      return takes || !isEmpty ? [makeBar(section, takes, isEmpty)] : [];
    });

    const dragged = { rows: listed, gone: own, sorted };

    shield.className = 'dragShield';
    document.body.append(shield);
    node.append(...bars.map(({ element }) => element));
    shadow.append(ghost);

    drag = {
      carried,
      dragged,
      places,
      lists: all,
      ghost,
      goal,
      shield,
      bars,
      held: Math.max(0, Math.min(rowHeight, at.y - row.getBoundingClientRect().top)),
      from: at.y,
      point: at,
      target: undefined,
      open: ownSlot(dragged),
      scrolled: scroller()?.scrollTop ?? 0,
      time: performance.now(),
      isBar: false,
      isWaiting: false,
    };

    node.dataset['dragging'] = '';
    openRoom(drag);
    frame = requestAnimationFrame(step);
  };

  const clearRows = () => {
    for (const row of drawnRows()) {
      row.style.transition = '';
      row.style.marginTop = '';
      row.removeAttribute('data-lifted');
    }

    for (const heading of shadow.querySelectorAll('[data-drop]')) {
      heading.removeAttribute('data-drop');
    }
  };

  const removeBars = ({ bars }: Drag) => {
    node.style.removeProperty('--tree-passed');
    shadow.host.removeAttribute('data-ahead');

    for (const { element } of bars) {
      element.remove();
    }
  };

  /** Takes away what a drop left on screen. */
  const rest = () => {
    clearTimeout(waiting);

    if (landed) {
      removeBars(landed);
    }

    landed?.ghost.remove();
    landed = undefined;
    clearRows();
    closeRoom();
  };

  /** Moves the row in hand to a height on screen, or lets it fade where nobody sees its new place. */
  const fly = ({ ghost }: Drag, top: number | undefined, fades: boolean) => {
    const from = ghost.style.transform;
    const to = top === undefined ? from : `translateY(${top}px)`;

    const last = { transform: to, ...(fades ? { opacity: 0 } : {}) };
    const duration = isStill() ? 0 : slide.duration;

    const flight = ghost.animate([{ transform: from }, last], {
      ...slide,
      duration,
      fill: 'forwards',
    });

    flight.addEventListener('finish', () => {
      if (landed?.ghost === ghost) {
        rest();
      }
    });
  };

  const flyHome = (now: Drag) => {
    const list = scroller();
    const listTop = (list?.getBoundingClientRect().top ?? 0) - roomAbove();
    const top = listTop - (list?.scrollTop ?? 0);
    const place = now.places.get(now.carried.paths[0] ?? '') ?? 0;

    now.isWaiting = false;
    now.target = undefined;
    now.open = ownSlot(now.dragged);
    now.isBar = false;
    removeBars(now);
    closeRoom();
    makeRoom(now);
    markTarget(now);

    fly(now, top + place * rowHeight, false);
  };

  /** The height on screen of a row, while the list shows all of it. */
  const topOf = (row: HTMLElement | undefined) => {
    const place = row?.getBoundingClientRect();
    const around = scroller()?.getBoundingClientRect();

    if (!place || !around) {
      return undefined;
    }

    const isSeen = place.top >= around.top && place.bottom <= around.bottom;

    return isSeen ? place.top - roomAbove() : undefined;
  };

  /** Slides the rows from where they were to the new order. */
  const slideRows = () => {
    if (isStill()) {
      return;
    }

    for (const row of drawnRows()) {
      const top = row.getBoundingClientRect().top;
      const by = (tops.get(row.dataset['itemPath'] ?? '') ?? top) - top;

      // Farther away, the list was scrolled.
      if (by !== 0 && Math.abs(by) <= rowHeight * 2) {
        row.animate({ marginTop: [by + 'px', '0px'] }, slide);
      }
    }
  };

  /** The rows show the new order, so the row in hand goes to its own. */
  const land = (now: Drag) => {
    const { files } = now.carried;

    removeBars(now);

    if (now.target?.section === now.dragged.sorted) {
      fillRoom();
    } else {
      closeRoom();
    }

    const row = rowAtPath(rowOf(files[0] ?? -1));
    const top = topOf(row);
    const isFile = row?.dataset['itemType'] === 'file';
    const isItself = top !== undefined && isFile && files.length === 1;

    now.isWaiting = false;
    slideRows();

    if (isItself) {
      row.dataset['lifted'] = 'alone';
    }

    fly(now, top, !isItself);
  };

  const isUnmoved = ({ dragged, target }: Drag) => {
    const { rows: listed, gone, sorted } = dragged;
    const isIn = gone !== undefined && listed[gone]?.section === target?.section;

    if (!isIn) {
      return target === undefined;
    }

    const heading = listed.findIndex((row) => row.isHeading && row.section === sorted);
    const slot = target?.slot;

    return slot === undefined || heading + 1 + slot === gone;
  };

  const finish = (isDropping: boolean) => {
    const now = drag;

    pressed = undefined;
    listening.abort();

    if (!now) {
      return;
    }

    cancelAnimationFrame(frame);
    drag = undefined;
    landed = now;
    now.shield.remove();
    delete node.dataset['dragging'];

    if (!isDropping || isUnmoved(now)) {
      flyHome(now);

      return;
    }

    const { target, carried, isBar } = now;
    const isPlaced = target?.slot !== undefined && !isBar;
    const before = isPlaced ? fileAfter(now.dragged, target) : undefined;

    now.isWaiting = true;

    waiting = setTimeout(() => {
      flyHome(now);
    }, longestWait);

    drop(carried.files, target?.section ?? '', before);
  };

  /** Picks up the pressed row once the pointer is far enough. The last drop has to land first. */
  const startAt = (point: Point) => {
    if (!pressed || landed) {
      return;
    }

    const { x, y } = pressed.at;

    if (Math.hypot(point.x - x, point.y - y) > minDistance) {
      start(pressed);
    }
  };

  const move = (event: PointerEvent) => {
    const point = { x: event.clientX, y: event.clientY };

    // The button can go up outside the window.
    if (event.buttons % 2 === 0) {
      finish(false);

      return;
    }

    if (drag) {
      event.preventDefault();
      drag.point = point;

      return;
    }

    startAt(point);
  };

  const release = (event: PointerEvent) => {
    const point = { x: event.clientX, y: event.clientY };

    // A quick flick can come without a move that is far enough.
    if (!drag) {
      startAt(point);
    }

    if (drag) {
      drag.point = point;

      document.addEventListener('click', suppressClick, { capture: true, once: true });

      // No click follows when the button goes up somewhere else.
      setTimeout(() => {
        document.removeEventListener('click', suppressClick, { capture: true });
      });
    }

    if (drag) {
      look(drag);
    }

    finish(true);
  };

  const cancel = () => {
    finish(false);
  };

  const escape = (event: KeyboardEvent) => {
    if (!drag) {
      return;
    }

    // Other keys would change the lists below the file.
    event.preventDefault();
    event.stopImmediatePropagation();

    if (event.key === 'Escape') {
      finish(false);
    }
  };

  const turn = (event: WheelEvent) => {
    if (drag) {
      scroller()?.scrollBy(0, event.deltaY);
    }
  };

  const listen = () => {
    listening.abort();
    listening = new AbortController();

    const { signal } = listening;

    document.addEventListener('pointermove', move, { capture: true, signal });
    document.addEventListener('pointerup', release, { capture: true, signal });
    document.addEventListener('pointercancel', cancel, { capture: true, signal });
    document.addEventListener('keydown', escape, { capture: true, signal });
    document.addEventListener('wheel', turn, { capture: true, passive: true, signal });
    window.addEventListener('blur', cancel, { signal });
  };

  const press = (event: PointerEvent) => {
    const isPlain = !event.ctrlKey && !event.metaKey && !event.shiftKey;
    const isMain = event.button === 0 && event.pointerType !== 'touch';
    const path = event.composedPath();
    const isButton = path.some((target) => target instanceof Element && target.role === 'button');

    if (!isMain || !isPlain || isButton) {
      return;
    }

    const row = path.find(
      (target): target is HTMLElement =>
        target instanceof HTMLElement && target.matches(rowSelector),
    );

    const at = row?.dataset['itemPath'];

    if (row && at !== undefined) {
      pressed = { path: at, at: { x: event.clientX, y: event.clientY } };
      listen();

      if (landed?.isWaiting === false) {
        rest();
      }
    }
  };

  node.addEventListener('pointerdown', press);

  return {
    /** Whether the new order comes from a drop. */
    isLanding: () => landed?.isWaiting === true,
    /** The rows are about to change. */
    settle: () => {
      // The new order can come while a file is still held, when the review loads again.
      if (drag) {
        finish(false);
      }

      if (landed?.isWaiting === true) {
        clearTimeout(waiting);

        const drawn = drawnRows();

        tops = new Map(
          drawn.map((row) => [row.dataset['itemPath'] ?? '', row.getBoundingClientRect().top]),
        );

        clearRows();
      } else {
        rest();
      }
    },
    /** The rows have changed. The tree draws them in the next frame. */
    arrive: () => {
      const now = landed;

      if (now) {
        requestAnimationFrame(() => {
          if (landed === now) {
            land(now);
          }
        });
      }
    },
    close: () => {
      finish(false);
      rest();
      node.removeEventListener('pointerdown', press);
    },
  };
};
