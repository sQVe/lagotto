import type { Html } from 'effect/ui/html';

import { button } from '../kit/button.ts';
import type { Folds } from '../kit/FileTree.ts';
import { icons } from '../kit/icons.ts';
import { tip } from '../kit/Tooltip.ts';

export const foldFilesNames = { collapse: 'Collapse all files', expand: 'Expand all files' };

export const foldFoldersNames = {
  collapse: 'Collapse all folders',
  expand: 'Expand all folders',
};

/** Whether some of the listed files are open, and whether some are closed. */
export const describeFiles = ({
  listed,
  closed,
}: {
  readonly listed: readonly number[];
  readonly closed: readonly number[];
}): typeof Folds.Type => {
  const shut = new Set(closed);

  return {
    open: listed.some((index) => !shut.has(index)),
    closed: listed.some((index) => shut.has(index)),
  };
};

/** Collapses all folders while one shows as open, and otherwise expands them. */
export const foldersButton = <M>(
  h: Html.H<M>,
  { open, closed }: typeof Folds.Type,
  pressed: (closed: boolean) => M,
): Html.Element<M, never, Html.Events, HTMLButtonElement, 'button'> => {
  const name = open ? foldFoldersNames.collapse : foldFoldersNames.expand;
  const icon = open ? icons.collapse : icons.expand;

  return button(h, 'icon', pressed(open))
    .class('foldersButton')
    .attr('aria-label', name)
    .attrs(tip(name))
    .disabled(!open && !closed)
    .children(
      h.svg
        .attr('viewBox', '0 0 16 16')
        .attr('aria-hidden', 'true')
        .children(h.path.attr('d', icon)),
    );
};
