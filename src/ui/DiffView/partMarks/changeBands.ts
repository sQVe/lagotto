import { connectedRows, extentIn } from '../layout/connectedRows.ts';
import type { ConnectedRows, Extent } from '../layout/connectedRows.ts';

/** Rows of a page that changed, or that a comment makes a change, and that look the same. */
interface Stretch {
  readonly from: number;
  readonly to: number;
  readonly isOld: boolean;
  readonly isNew: boolean;
  readonly isCurrent: boolean;
  readonly isViewed: boolean;
}

type Column = ConnectedRows['left'];

/** Where the space between the columns starts and ends, and how wide the page is. */
interface Room {
  readonly start: number;
  readonly end: number;
  readonly width: number;
}

/** Draws bands between two columns that join the old and the new lines of each change. */
export interface ChangeBands {
  /** Notes that the marks on a drawn page changed. */
  readonly expect: (root: ShadowRoot) => void;
  /** Draws the bands of the pages that were noted. It measures them, so call it after a draw. */
  readonly draw: () => void;
}

const namespace = 'http://www.w3.org/2000/svg';
const splitPage = 'pre[data-diff-type="split"]';
/** How far a curve goes on straight at either end, as a part of the space between the columns. */
const straight = 0.3;
/** Keeps the outline inside the page, where half of its line would be cut off. */
const inset = 0.5;
/** How far a band goes on over the lines at either end, so that no light line is left between them. */
const overlap = 1;
/** How high a band is in a column that has none of its lines. */
const neck = 2;
/** The radius of the outline, as of the frame around a change in other layouts. */
const round = 4;

export const hasBands = (root: ShadowRoot): boolean => root.querySelector(splitPage) !== null;

/** The rows of a column that a band can join, each by itself. */
const partsOf = (column: Column, isOldSide: boolean) =>
  column.flatMap(({ element, row }): Stretch[] => {
    const isChanged = element.dataset.lineType?.startsWith('change-') === true;
    const isCurrent = element.hasAttribute('data-current');
    const isViewed = element.hasAttribute('data-viewed');
    const isOld = isChanged && isOldSide;
    const isNew = isChanged && !isOldSide;

    return isChanged || isCurrent
      ? [{ from: row, to: row, isOld, isNew, isCurrent, isViewed }]
      : [];
  });

const join = (one: Stretch, other: Stretch): Stretch => ({
  from: one.from,
  to: other.to,
  isOld: one.isOld || other.isOld,
  isNew: one.isNew || other.isNew,
  isCurrent: one.isCurrent || other.isCurrent,
  isViewed: one.isViewed && other.isViewed,
});

const isChange = ({ isOld, isNew }: Stretch) => isOld || isNew;

const looksSame = (one: Stretch, other: Stretch) => {
  const isSameMark = one.isCurrent === other.isCurrent && one.isViewed === other.isViewed;

  return isSameMark && isChange(one) === isChange(other);
};

/** Joins rows below each other that look the same. */
export const stretchesIn = ({ left, right }: Pick<ConnectedRows, 'left' | 'right'>): Stretch[] => {
  const rows = new Map<number, Stretch>();

  for (const part of [...partsOf(left, true), ...partsOf(right, false)]) {
    const beside = rows.get(part.from);
    const joined = beside ? join(beside, part) : part;

    rows.set(part.from, joined);
  }

  const stretches: Stretch[] = [];

  for (const next of Array.from(rows.values()).toSorted((a, b) => a.from - b.from)) {
    const above = stretches.at(-1);

    if (above?.to === next.from - 1 && looksSame(above, next)) {
      stretches[stretches.length - 1] = join(above, next);
    } else {
      stretches.push(next);
    }
  }

  return stretches;
};

const kindOf = ({ isOld, isNew }: Stretch) => {
  if (isOld && isNew) {
    return 'edited';
  }

  return isOld ? 'removed' : 'added';
};

const svg = (name: string, attributes: Readonly<Record<string, string>>) => {
  const element = document.createElementNS(namespace, name);

  for (const [key, value] of Object.entries(attributes)) {
    element.setAttribute(key, value);
  }

  return element;
};

/** Goes from old to new lines, so the color does too. */
const gradient = (id: string) => {
  const element = svg('linearGradient', { id });

  element.append(
    svg('stop', { class: 'bandStart', offset: '0' }),
    svg('stop', { class: 'bandEnd', offset: '1' }),
  );

  return element;
};

/** The two curves between the columns: down along the tops, and back along the bottoms. */
const curvesOf = (old: Extent, next: Extent, { start, end }: Room) => {
  const bend = (end - start) * straight;

  return {
    down: `C${start + bend} ${old.top} ${end - bend} ${next.top} ${end} ${next.top}`,
    back: `C${end - bend} ${next.bottom} ${start + bend} ${old.bottom} ${start} ${old.bottom}`,
  };
};

const isEmpty = ({ top, bottom }: Extent) => top === bottom;

/** Makes a place without lines as high as the line across it, on the side that its band goes to. */
export const withNeck = (extent: Extent, beside: Extent): Extent => {
  const { top } = extent;

  if (!isEmpty(extent)) {
    return extent;
  }

  return top >= beside.bottom ? { top: top - neck, bottom: top } : { top, bottom: top + neck };
};

const dataOf = (stretch: Stretch) => ({
  'data-kind': kindOf(stretch),
  'data-from': String(stretch.from),
  'data-to': String(stretch.to),
  ...(stretch.isViewed && { 'data-viewed': '' }),
});

/** Where the outline goes, half a pixel in so that it is sharp and not cut off. */
export const outlined = (extent: Extent, beside: Extent): Extent => {
  const { top, bottom } = extent;

  if (!isEmpty(extent)) {
    return { top: top + inset, bottom: bottom - inset };
  }

  const line = top >= beside.bottom ? top - inset : top + inset;

  return { top: line, bottom: line };
};

const bandOf = (stretch: Stretch, old: Extent, next: Extent, room: Room) => {
  const { down, back } = curvesOf(old, next, room);
  // A band without a neck would stick out of its outline.
  const start = room.start - (isEmpty(old) ? 0 : overlap);
  const end = room.end + (isEmpty(next) ? 0 : overlap);
  const across = `H${room.start}${down}H${end}V${next.bottom}H${room.end}${back}`;

  return svg('path', {
    class: 'band',
    ...dataOf(stretch),
    d: `M${start} ${old.top}${across}H${start}Z`,
  });
};

const within = ({ top, bottom }: Extent): Extent => ({
  top: top + neck / 2,
  bottom: bottom - neck / 2,
});

/** The edges of a band, as thick as the line across an empty column, which they go on from. */
const edgesOf = (stretch: Stretch, old: Extent, next: Extent, room: Room) => {
  const [one, other] = [within(old), within(next)];
  const { down, back } = curvesOf(one, other, room);

  return svg('path', {
    class: 'bandEdges',
    ...dataOf(stretch),
    d: `M${room.start} ${one.top}${down}M${room.end} ${other.bottom}${back}`,
  });
};

/** The line across the column that has none of the lines. */
const placeOf = (stretch: Stretch, { top, bottom }: Extent, { start, end, width }: Room) => {
  const kind = kindOf(stretch);
  const middle = (top + bottom) / 2;
  const d = kind === 'added' ? `M0 ${middle}H${start}` : `M${end} ${middle}H${width}`;

  return svg('path', {
    class: 'bandPlace',
    ...dataOf(stretch),
    d,
  });
};

/** Covers the corners of colored lines at one side of the page, where the outline is round. */
const cornersAt = (edge: number, inward: 1 | -1, extent: Extent) => {
  const { top, bottom } = extent;

  if (isEmpty(extent)) {
    return [];
  }

  const [along, outside] = [round * inward, inward > 0 ? 0 : 1];
  const above = `M${edge} ${top}h${along}a${round} ${round} 0 0 ${outside} ${-along} ${round}Z`;
  const below = `M${edge} ${bottom}h${along}a${round} ${round} 0 0 ${1 - outside} ${-along} ${-round}Z`;

  return [svg('path', { class: 'bandCorner', d: above + below })];
};

const turn = (x: number, y: number) => `a${round} ${round} 0 0 1 ${x * round} ${y * round}`;

/** Goes around the lines in both columns, and once across a column that has none of them. */
const outlineOf = (old: Extent, next: Extent, room: Room) => {
  const { start, end, width } = room;
  const [one, other] = [outlined(old, next), outlined(next, old)];
  const { down, back } = curvesOf(one, other, room);
  const edge = width - inset;
  const from = isEmpty(old) ? `M${start} ${one.top}` : `M${inset + round} ${one.top}H${start}`;

  const right = isEmpty(next)
    ? ''
    : `H${edge - round}${turn(1, 1)}V${other.bottom - round}${turn(-1, 1)}H${end}`;

  const left = isEmpty(old)
    ? ''
    : `H${inset + round}${turn(-1, -1)}V${one.top + round}${turn(1, -1)}`;

  const acrossOld = isEmpty(old) ? `M${inset} ${one.top}H${start}` : '';
  const acrossNew = isEmpty(next) ? `M${end} ${other.top}H${edge}` : '';
  const d = `${from}${down}${right}${back}${left}Z${acrossOld}${acrossNew}`;

  return [
    ...cornersAt(0, 1, old),
    ...cornersAt(width, -1, next),
    svg('path', { class: 'bandOutline', d }),
  ];
};

const pathsOf = (stretch: Stretch, old: Extent, next: Extent, room: Room) => {
  const outline = stretch.isCurrent ? outlineOf(old, next, room) : [];

  if (!isChange(stretch)) {
    return outline;
  }

  const endAt = stretch.isCurrent ? outlined : withNeck;
  const [left, right] = [endAt(old, next), endAt(next, old)];
  const band = bandOf(stretch, left, right, room);

  // The outline is an edge, and goes across an empty column itself.
  if (stretch.isCurrent) {
    return [band, ...outline];
  }

  const edges = stretch.isViewed ? [edgesOf(stretch, left, right, room)] : [];

  if (kindOf(stretch) === 'edited') {
    return [...edges, band];
  }

  const empty = isEmpty(old) ? left : right;

  return [...edges, band, placeOf(stretch, empty, room)];
};

/** What the lines of a band show together, apart from their own color. */
const looks = ['data-lit', 'data-selected'];

/** Gives a band the look of its lines while all of them have it. */
const lightBands = (root: ShadowRoot) => {
  const { left, right } = connectedRows(root, '[data-column-number]');
  const lines = [...left, ...right];

  for (const band of root.querySelectorAll<SVGElement>('.band, .bandEdges, .bandPlace')) {
    const [from, to] = [Number(band.dataset.from), Number(band.dataset.to)];
    const own = lines.filter(({ row }) => row >= from && row <= to);

    for (const look of looks) {
      band.toggleAttribute(
        look,
        own.every(({ element }) => element.hasAttribute(look)),
      );
    }

    for (const { element } of own) {
      element.toggleAttribute('data-change-lit', band.hasAttribute('data-lit'));
    }
  }
};

const lighting = (records: readonly MutationRecord[]) => {
  const roots = new Set(records.map(({ target }) => target.getRootNode()));

  for (const root of roots) {
    if (root instanceof ShadowRoot) {
      lightBands(root);
    }
  }
};

const drawPage = (root: ShadowRoot) => {
  const old = root.querySelector(splitPage + ' > [data-deletions]')?.getBoundingClientRect();
  const next = root.querySelector(splitPage + ' > [data-additions]')?.getBoundingClientRect();

  root.querySelector('.bands')?.remove();

  if (!old || !next) {
    return;
  }

  const { left, top, width } = root.host.getBoundingClientRect();
  const room = { start: old.right - left, end: next.left - left, width };
  const columns = connectedRows(root, '[data-column-number]');

  const placeIn = (column: Column, { from, to }: Stretch) => {
    const extent = extentIn(column, from, to) ?? { top, bottom: top };

    return { top: extent.top - top, bottom: extent.bottom - top };
  };

  const paths = stretchesIn(columns).flatMap((stretch) =>
    pathsOf(stretch, placeIn(columns.left, stretch), placeIn(columns.right, stretch), room),
  );

  const bands = svg('svg', { class: 'bands', 'aria-hidden': 'true' });

  bands.append(gradient('edited'), gradient('edited-lit'), ...paths);
  root.append(bands);
  lightBands(root);
};

/** `moved` hears of each page whose lines can be somewhere else, though its marks are the same. */
export const changeBands = (
  signal: AbortSignal,
  moved: (root: ShadowRoot) => void,
): ChangeBands => {
  const expected = new Set<ShadowRoot>();
  const watched = new WeakSet<Element>();
  let observer: ResizeObserver | undefined;
  let lights: MutationObserver | undefined;

  const resized = (entries: readonly ResizeObserverEntry[]) => {
    const roots = new Set<ShadowRoot>();

    for (const { target } of entries) {
      const root = target.getRootNode();

      if (root instanceof ShadowRoot && root.host.isConnected) {
        roots.add(root);
      } else {
        observer?.unobserve(target);
        watched.delete(target);
      }
    }

    for (const root of roots) {
      moved(root);
      drawPage(root);
    }
  };

  /** Lines move when a column gets another width or a comment, which changes no mark. */
  const watch = (root: ShadowRoot) => {
    for (const column of root.querySelectorAll(splitPage + ' > [data-code]')) {
      if (!watched.has(column)) {
        watched.add(column);
        observer ??= new ResizeObserver(resized);
        observer.observe(column);
        lights ??= new MutationObserver(lighting);
        lights.observe(column, { attributeFilter: looks, subtree: true });
      }
    }
  };

  signal.addEventListener('abort', () => {
    observer?.disconnect();
    lights?.disconnect();
    expected.clear();
  });

  return {
    expect(root): void {
      expected.add(root);
    },
    draw(): void {
      for (const root of expected) {
        if (root.host.isConnected) {
          drawPage(root);
          watch(root);
        }
      }

      expected.clear();
    },
  };
};
