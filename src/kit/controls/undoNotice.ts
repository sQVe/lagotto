import type { Html } from 'effect/ui/html';

import { button } from './button.ts';

/** Says what was just done, and offers to take it back. */
export const undoNotice = <M>(
  h: Html.H<M>,
  said: string,
  messages: { readonly undo: M; readonly close: M },
): Html.Element<M, never, Html.Events, HTMLDivElement, 'div'> =>
  h.div
    .class('alert', 'calm')
    .children(
      h.p.attr('role', 'status').children(said),
      button(h, 'small', messages.undo).children('Undo'),
      button(h, 'small', messages.close).children('Close'),
    );
