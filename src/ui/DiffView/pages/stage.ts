import { setTip } from '../../../kit/overlays/Tooltip.ts';
import { pixels } from '../../../kit/style/rowHeights.ts';
import { blockKey } from '../layout/reviewLayout.ts';
import type { Block } from '../layout/reviewLayout.ts';
import { isReserved } from '../mounted.ts';
import type { Mounted, MountedBlocks } from '../mounted.ts';

interface Context {
  readonly node: HTMLElement;
  /** Holds the header of the file at the top of the screen. */
  readonly dock: HTMLElement;
  /** What is as high as the review, or as high as the browser allows. */
  readonly track: HTMLElement;
  readonly canvas: HTMLElement;
  readonly mounted: MountedBlocks;
  readonly isClosed: (index: number) => boolean;
  readonly attach: (block: Block, anchorElement: Element | null) => void;
}

/** Puts the drawn blocks in their places. */
export interface Stage {
  /** Draws the blocks that are not there yet, and moves the others. Answers with the new ones. */
  readonly sync: (needed: Iterable<Block>, visible: Block, shift: number) => readonly Mounted[];
  /**
   * Chromium scrolls before the pages are drawn. The stage spans the drawn pages and sticks at
   * their ends, so a fast scroll stops at the last page instead of showing an empty pane.
   */
  readonly place: (
    blocks: readonly Block[],
    view: { readonly top: number; readonly height: number },
    shift: number,
  ) => void;
  readonly positionHeader: (block: Block, item: Mounted) => void;
}

export const createStage = ({
  node,
  dock,
  track,
  canvas,
  mounted,
  isClosed,
  attach,
}: Context): Stage => {
  const spacer = document.createElement('div');
  const stage = document.createElement('div');

  stage.className = 'stage';
  stage.append(canvas);
  track.append(spacer, stage);

  const positionHeader = (block: Block, item: Mounted) => {
    const expanded = !isClosed(block.index);

    if (item.expanded === expanded) {
      return;
    }

    item.headerButton ??= item.element.querySelector('button') ?? undefined;
    const button = item.headerButton;
    const action = expanded ? 'Collapse file' : 'Expand file';

    if (button) {
      item.expanded = expanded;
      button.setAttribute('aria-expanded', String(expanded));
      setTip(button, action, block.file.shownPath ?? block.file.path);
    }
  };

  const position = (block: Block, item: Mounted, shift: number) => {
    const { element } = item;

    item.block = block;
    const targetTop = block.top - shift;

    if (item.top !== targetTop) {
      item.top = targetTop;
      element.style.top = targetTop + 'px';
    }

    if (block.fileNotes) {
      if (
        element.childElementCount !== block.fileNotes.length ||
        block.fileNotes.some((box, i) => element.children[i] !== box)
      ) {
        element.replaceChildren(...block.fileNotes);
      }

      return;
    }

    if (block.page < 0) {
      positionHeader(block, item);

      return;
    }

    // A new width can change the plan before the page is drawn, or when it cannot load.
    if (block.row === undefined && isReserved(element)) {
      element.style.height = block.height + 'px';
    }

    for (const name of ['groupStart', 'codeContinuation'] as const) {
      const isOn = block[name] === true;

      if (item[name] !== isOn) {
        item[name] = isOn;
        element.classList.toggle(name, isOn);
      }
    }
  };

  const dockHeader = (block: Block) => {
    const heading = mounted.get(blockKey(block))?.element;

    if (heading && heading.parentElement !== dock) {
      const previous = dock.firstElementChild;
      const focused = document.activeElement;
      const incoming = focused instanceof HTMLElement && heading.contains(focused);

      if (previous) {
        if (previous.contains(focused)) {
          node.focus({ preventScroll: true });
        }

        canvas.append(previous);
      }

      dock.append(heading);

      if (incoming) {
        focused.focus({ preventScroll: true });
      }
    }
  };

  const putBefore = (element: HTMLElement, cursor: Element | null) => {
    const above = cursor?.previousElementSibling ?? null;

    if (!element.contains(document.activeElement)) {
      canvas.insertBefore(element, cursor);

      return;
    }

    // Moving it would take the focus out of it, so move what is before it.
    while (element.previousElementSibling && element.previousElementSibling !== above) {
      canvas.append(element.previousElementSibling);
    }
  };

  return {
    sync(needed, visible, shift): readonly Mounted[] {
      const added: Mounted[] = [];
      let cursor: Element | null = null;

      for (const block of needed) {
        const id = blockKey(block);
        const isNew = !mounted.has(id);

        if (isNew) {
          const insertAt = block === visible ? null : cursor;

          attach(block, insertAt);
        }

        const item = mounted.get(id);

        if (!item) {
          continue;
        }

        if (isNew) {
          added.push(item);
        }

        position(block, item, shift);

        if (block === visible) {
          dockHeader(visible);
          cursor = canvas.firstElementChild;
        } else {
          if (!isNew && item.element !== cursor) {
            putBefore(item.element, cursor);
          }

          cursor = item.element.nextElementSibling;
        }
      }

      return added;
    },
    place(blocks, view, shift): void {
      let first = view.top;
      let last = view.top + view.height;

      for (const block of blocks) {
        first = Math.min(first, block.top);
        last = Math.max(last, block.top + block.height);
      }

      const start = Math.max(0, first - shift);
      const height = last - shift - start;
      const inset = pixels(Math.min(0, view.height - height));

      spacer.style.height = pixels(start);
      stage.style.height = pixels(height);
      stage.style.top = inset;
      stage.style.bottom = inset;
      canvas.style.top = pixels(-start);
    },
    positionHeader,
  };
};
