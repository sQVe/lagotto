import type { Html } from 'effect/ui/html';

import { tip } from '../overlays/Tooltip.ts';

/** Something that goes on elsewhere, and whether the reader has to do anything about it. */
export interface Status {
  readonly kind: 'urgent' | 'busy' | 'done';
  readonly says: string;
}

export const drawStatus = <M>(
  h: Html.H<M>,
  { kind, says }: Status,
): Html.Element<M, never, Html.Events, HTMLSpanElement, 'span'> =>
  h.span
    .class('status')
    .attr('data-kind', kind)
    .attrs(tip(says))
    .children(h.span.class('statusText').children(says));
