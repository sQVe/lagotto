import type { FileTree as Tree, FileTreeVisibleRow } from '@pierre/trees';

import { scrollKeys } from '../keyboard/scrollKeys.ts';
import { rowHeights } from '../style/rowHeights.ts';

type Press = Event &
  Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'key' | 'metaKey' | 'repeat' | 'shiftKey'>;

const steps: Readonly<Record<string, 'down' | 'up'>> = { j: 'down', k: 'up' };

/** The letters that go through a list as the arrows do. */
const readStep = ({ altKey, ctrlKey, key, metaKey, shiftKey }: Press) => {
  const isModified = [altKey, ctrlKey, metaKey, shiftKey].includes(true);

  return isModified ? undefined : steps[key.toLowerCase()];
};

/**
 * Takes the keys that go through the list, and tells the row that one leads to from the row with the focus. The
 * first of two letters, and a wrong second one, lead to none but are not for the diff either.
 */
export const scrolling = (
  tree: Pick<Tree, 'getFocusedIndex' | 'getVisibleCount' | 'getVisibleRows'>,
  node: Pick<HTMLElement, 'clientHeight'>,
): ((event: Press) => FileTreeVisibleRow | undefined) => {
  const read = scrollKeys();

  return (event) => {
    const scrolled = read(event) ?? readStep(event);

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

    const places = {
      halfDown: from + half,
      halfUp: from - half,
      start: 0,
      end,
      down: from + 1,
      up: from - 1,
    };

    const next = Math.min(end, Math.max(0, places[scrolled]));

    return tree.getVisibleRows(next, next)[0];
  };
};
