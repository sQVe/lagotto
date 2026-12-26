import { pixels, rowHeights } from '../../kit/style/rowHeights.ts';
import { dockInput } from './fileHeader/fileHeader.ts';
import { scrollBar } from './scroll/bar.ts';

/** The elements that the review is drawn in. */
interface PaneFrame {
  /** Holds the header of the file at the top of the screen. */
  readonly dock: HTMLElement;
  /** Scrolls the review. */
  readonly node: HTMLElement;
  /** What is as high as the review, or as high as the browser allows. */
  readonly track: HTMLElement;
  readonly canvas: HTMLElement;
}

/** Replaces what is in the root with an empty review. */
export const paneFrame = (root: HTMLElement, signal: AbortSignal): PaneFrame => {
  const dock = document.createElement('div');
  const node = document.createElement('div');
  const focusRing = document.createElement('div');
  const track = document.createElement('div');
  const canvas = document.createElement('div');

  dock.className = 'fileDock';
  dock.style.height = pixels(rowHeights.windowHeader);
  node.className = 'diff';
  node.tabIndex = 0;
  focusRing.className = 'diffFocus';
  focusRing.setAttribute('aria-hidden', 'true');
  track.className = 'track';
  canvas.className = 'canvas';
  const bar = scrollBar(node, track, signal);

  root.replaceChildren(dock, node, focusRing, bar);
  dockInput(dock, node, signal);
  dockInput(bar, node, signal);

  return { dock, node, track, canvas };
};
