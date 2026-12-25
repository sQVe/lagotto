import { onMac } from '../../../kit/keyboard/platform.ts';
import { firstStop } from '../layout/stops.ts';
import type { Stop } from '../layout/stops.ts';
import type { Mounted, MountedBlocks } from '../mounted.ts';
import { emptyCell, numberAt, numberCell } from '../selection/codeRange.ts';
import type { Hunk } from '../selection/picks.ts';
import type { PartMarks } from './partMarks.ts';

interface Context {
  readonly mounted: MountedBlocks;
  readonly stops: () => readonly Stop[];
  readonly depthOf: (stop: Stop) => number;
}

interface Watched {
  readonly root: HTMLElement;
  readonly node: HTMLElement;
  readonly signal: AbortSignal;
  readonly mounted: MountedBlocks;
  readonly pointed: PointedChange;
  readonly marks: Pick<PartMarks, 'hunkOf'>;
  readonly light: (hunk: Hunk | undefined) => void;
  /** Makes a file the current one without going there. */
  readonly pickFile: (index: number) => void;
  readonly pickStop: (stop: Stop) => void;
}

/** Finds the change that the pointer is at. */
export interface PointedChange {
  readonly changeAt: (item: Mounted, event: MouseEvent) => Stop | undefined;
  /** The change that the pointer is at the colored edge of, which reaches to the line number. */
  readonly edgeAt: (event: MouseEvent) => Stop | undefined;
}

/** How far from the left the colored edge of a change reacts where there is no line number. */
const edgeWidth = 12;

/** How far from the left a line number starts, or nothing in a cell without one. */
const numberStart = (cell: HTMLElement) => {
  const number = cell.querySelector('[data-line-number-content]');

  if (!number) {
    return undefined;
  }

  const text = document.createRange();

  text.selectNodeContents(number);

  return text.getBoundingClientRect().left - cell.getBoundingClientRect().left;
};

export const pointedChange = ({ mounted, stops, depthOf }: Context): PointedChange => {
  const changeAt = ({ block, element }: Mounted, event: MouseEvent) => {
    const onLine = event.composedPath().some((item) => {
      const { lineType, gutterBuffer } = item instanceof HTMLElement ? item.dataset : {};

      // The empty space beside lines that only the other version has is part of their change.
      return lineType?.startsWith('change-') === true || gutterBuffer === 'buffer';
    });

    const isChange = onLine || block.row?.changed === true;

    if (block.page < 0 || !isChange) {
      return undefined;
    }

    const all = stops();
    const depth = event.clientY - element.getBoundingClientRect().top;

    const place = firstStop(all, (stop) => {
      const isHere = stop.block === block && depthOf(stop) <= depth;

      return isHere || stop.block.top < block.top;
    });

    const stop = all[place - 1];

    return stop?.block.index === block.index ? stop : undefined;
  };

  const edgeAt = (event: MouseEvent) => {
    const { target } = event;
    const items = Array.from(mounted.values());
    const item = items.find(({ element }) => target instanceof Node && element.contains(target));
    const colored = item?.block.row ? item.element : (numberCell(event) ?? emptyCell(event));

    if (!item || !colored) {
      return undefined;
    }

    const { left, width: full } = colored.getBoundingClientRect();
    const isEmpty = colored.dataset.gutterBuffer !== undefined;
    const reach = isEmpty ? full : Math.max(edgeWidth, numberStart(colored) ?? 0);

    return event.clientX - left < reach ? changeAt(item, event) : undefined;
  };

  return { changeAt, edgeAt };
};

/** Lights up what a click would select, and makes the file and change under a press the current ones. */
export const watchPointer = ({
  root,
  node,
  signal,
  mounted,
  pointed: { changeAt, edgeAt },
  marks,
  light,
  pickFile,
  pickStop,
}: Watched): void => {
  let pointed: Stop | HTMLElement | undefined;

  /** Lights up what a click selects: a change at its edge, or a line at its number. */
  const pointAt = (event?: MouseEvent) => {
    const stop = event && edgeAt(event);
    const next = stop ?? (event && numberCell(event));

    if (next === pointed) {
      return;
    }

    pointed = next;

    const line = event && !stop ? numberAt(event) : undefined;

    light(line && { kind: 'code', ranges: [line] });

    const show = (hunk: Hunk | undefined) => {
      if (pointed === stop) {
        light(hunk);
      }
    };

    if (stop) {
      // A page that cannot load lights up nothing.
      marks
        .hunkOf(stop)
        .then(show)
        .catch(() => undefined);
    }
  };

  node.addEventListener(
    'pointermove',
    (event) => {
      if (event.buttons === 0) {
        pointAt(event);
      }
    },
    { signal },
  );

  // A scroll moves the hunk away from the pointer.
  for (const event of ['pointerleave', 'scroll']) {
    node.addEventListener(
      event,
      () => {
        pointAt();
      },
      { signal },
    );
  }

  root.addEventListener(
    'pointerdown',
    (event) => {
      const { target, button } = event;

      const opensMenu = onMac && event.ctrlKey;

      if (button === 0 && !opensMenu && target instanceof Node) {
        const item = Array.from(mounted.values()).find(({ element }) => element.contains(target));

        if (item) {
          pickFile(item.block.index);

          const stop = changeAt(item, event);

          if (stop) {
            pickStop(stop);
          }
        }
      }
    },
    { signal },
  );
};
