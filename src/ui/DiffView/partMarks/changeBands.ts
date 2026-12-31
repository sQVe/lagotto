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
const straight = 0.4;
/** Keeps the outline inside the page, where half of its line would be cut off. */
const inset = 0.5;
/** How far a band goes on over the lines at either end, so that no light line is left between them. */
const overlap = 1;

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
const gradient = () => {
  const element = svg('linearGradient', { id: 'edited' });

  element.append(
    svg('stop', { class: 'bandStart', offset: '0' }),
    svg('stop', { class: 'bandEnd', offset: '1' }),
  );

  return element;
};

const pathsOf = (stretch: Stretch, old: Extent, next: Extent, { start, end, width }: Room) => {
  const bend = (end - start) * straight;
  const down = `C${start + bend} ${old.top} ${end - bend} ${next.top} ${end} ${next.top}`;
  const back = `C${end - bend} ${next.bottom} ${start + bend} ${old.bottom} ${start} ${old.bottom}`;
  const kind = kindOf(stretch);
  const paths: Element[] = [];

  if (isChange(stretch) && !stretch.isViewed) {
    const across = `H${start}${down}H${end + overlap}V${next.bottom}H${end}${back}`;
    const d = `M${start - overlap} ${old.top}${across}H${start - overlap}Z`;

    paths.push(svg('path', { class: 'band', 'data-kind': kind, d }));

    if (kind !== 'edited') {
      const line = kind === 'added' ? `M0 ${old.top}H${start}` : `M${end} ${next.top}H${width}`;

      paths.push(svg('path', { class: 'bandPlace', 'data-kind': kind, d: line }));
    }
  }

  if (stretch.isCurrent) {
    const d = `M${inset} ${old.top}H${start}${down}H${width - inset}V${next.bottom}H${end}${back}H${inset}Z`;

    paths.push(svg('path', { class: 'bandOutline', d }));
  }

  return paths;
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

  bands.append(gradient(), ...paths);
  root.append(bands);
};

/** `moved` hears of each page whose lines can be somewhere else, though its marks are the same. */
export const changeBands = (
  signal: AbortSignal,
  moved: (root: ShadowRoot) => void,
): ChangeBands => {
  const expected = new Set<ShadowRoot>();
  const watched = new WeakSet<Element>();
  let observer: ResizeObserver | undefined;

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
      }
    }
  };

  signal.addEventListener('abort', () => {
    observer?.disconnect();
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
