import { onMac } from '../../../kit/keyboard/platform.ts';
import { pointedRow } from '../layout/connectedRows.ts';
import type { StopList } from '../layout/stopList.ts';
import { firstStop } from '../layout/stops.ts';
import type { Stop } from '../layout/stops.ts';
import type { Mounted, MountedBlocks } from '../mounted.ts';
import { emptyCell, numberAt, numberCell } from '../selection/codeRange.ts';
import type { Hunk } from '../selection/picks.ts';
import type { PartMarks } from './partMarks.ts';
import type { SelectedButtons } from './selectedButtons.ts';

interface Context {
  readonly mounted: MountedBlocks;
  readonly stops: () => readonly Stop[];
  readonly depthOf: (stop: Stop) => number;
  readonly drawing: () => { readonly connected: boolean };
}

interface Watched {
  readonly root: HTMLElement;
  readonly node: HTMLElement;
  readonly signal: AbortSignal;
  readonly mounted: MountedBlocks;
  readonly pointed: PointedChange;
  readonly marks: Pick<PartMarks, 'hunkOf'>;
  readonly light: (hunk: Hunk | undefined) => void;
  readonly move: {
    /** Makes a file the current one without going there. */
    readonly pick: (index: number) => void;
    readonly toChange: (index: number, change: number, go: boolean) => void;
  };
  readonly stops: Pick<StopList, 'numberAt'>;
  readonly buttons: Pick<SelectedButtons, 'open'>;
}

/** Finds the change that the pointer is at. */
export interface PointedChange {
  readonly changeAt: (item: Mounted, event: MouseEvent) => Stop | undefined;
  /** The change whose bar the pointer is at, or the space on either side of its line number. */
  readonly edgeAt: (event: MouseEvent) => Stop | undefined;
}

/** Whether the pointer is on a line number, and not on the space around it. */
const isOnNumber = (cell: HTMLElement, { clientX }: MouseEvent) => {
  const number = cell.querySelector('[data-line-number-content]');

  if (!number) {
    return false;
  }

  const text = document.createRange();

  text.selectNodeContents(number);

  const { left, right } = text.getBoundingClientRect();

  return clientX >= left && clientX < right;
};

/** Whether the pointer is left of the text of a rendered document, where its bars are. */
const isBeforeText = (row: HTMLElement, { clientX }: MouseEvent) => {
  const text = row.querySelector('.rowText');

  return text !== null && clientX < text.getBoundingClientRect().left;
};

export const pointedChange = ({ mounted, stops, depthOf, drawing }: Context): PointedChange => {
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

    // Connected columns have lines of several changes at the same height.
    const row = drawing().connected ? pointedRow(event) : undefined;

    const isPassed = (stop: Stop) => (row === undefined ? depthOf(stop) <= depth : stop.row <= row);

    const place = firstStop(all, (stop) => {
      const isHere = stop.block === block && isPassed(stop);

      return isHere || stop.block.top < block.top;
    });

    const stop = all[place - 1];

    return stop?.block.index === block.index ? stop : undefined;
  };

  const edgeAt = (event: MouseEvent) => {
    const { target } = event;
    const items = Array.from(mounted.values());
    const item = items.find(({ element }) => target instanceof Node && element.contains(target));

    if (!item) {
      return undefined;
    }

    const cell = numberCell(event) ?? emptyCell(event);

    const isEdge = item.block.row
      ? isBeforeText(item.element, event)
      : cell !== undefined && !isOnNumber(cell, event);

    return isEdge ? changeAt(item, event) : undefined;
  };

  return { changeAt, edgeAt };
};

/** Lights up what a click would go to or select, and makes the file and change under a press the current ones. */
export const watchPointer = ({
  root,
  node,
  signal,
  mounted,
  pointed: { changeAt, edgeAt },
  marks,
  light,
  move,
  stops,
  buttons,
}: Watched): void => {
  let pointed: Stop | HTMLElement | undefined;

  /** Lights up what a click is for: a change at its edge, or a line at its number. */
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

  const pressAt = (item: Mounted, event: PointerEvent) => {
    move.pick(item.block.index);

    const stop = changeAt(item, event);

    if (!stop) {
      return;
    }

    const selects = event.ctrlKey || event.metaKey || event.shiftKey;

    move.toChange(stop.block.index, stops.numberAt(stop), false);

    if (!selects && edgeAt(event)) {
      buttons.open(stop);
    }
  };

  root.addEventListener(
    'pointerdown',
    (event) => {
      const { target, button } = event;

      const opensMenu = onMac && event.ctrlKey;

      if (button === 0 && !opensMenu && target instanceof Node) {
        const item = Array.from(mounted.values()).find(({ element }) => element.contains(target));

        if (item) {
          pressAt(item, event);
        }
      }
    },
    { signal },
  );
};
