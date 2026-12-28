import type { FileTree as Tree, FileTreeVisibleRow } from '@pierre/trees';

import { scrollKeys } from '../keyboard/scrollKeys.ts';
import { rowHeights } from '../style/rowHeights.ts';

/**
 * Takes the keys for scrolling, and tells the row that one leads to from the row with the focus. The
 * first of two letters, and a wrong second one, lead to none but are not for the diff either.
 */
export const scrolling = (
  tree: Tree,
  node: HTMLElement,
): ((event: KeyboardEvent) => FileTreeVisibleRow | undefined) => {
  const read = scrollKeys();

  return (event) => {
    const scrolled = read(event);

    if (scrolled === undefined) {
      return undefined;
    }

    event.preventDefault();
    event.stopImmediatePropagation();

    if (scrolled === 'waits' || scrolled === 'mistaken') {
      return undefined;
    }

    const end = tree.getVisibleCount() - 1;
    const half = Math.max(1, Math.floor(node.clientHeight / 2 / rowHeights.fileRow));
    const from = tree.getFocusedIndex();
    const places = { halfDown: from + half, halfUp: from - half, start: 0, end };
    const next = Math.min(end, Math.max(0, places[scrolled]));

    return tree.getVisibleRows(next, next)[0];
  };
};
