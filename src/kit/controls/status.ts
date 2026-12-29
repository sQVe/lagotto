import type { Html } from 'effect/ui/html';

import { tip } from '../overlays/Tooltip.ts';

/** Whether something goes on elsewhere. */
export interface Status {
  readonly kind: 'busy' | 'done';
  readonly says: string;
  /** What its tooltip says after that. */
  readonly about?: string | undefined;
}

export const drawStatus = <M>(
  h: Html.H<M>,
  { kind, says, about }: Status,
): Html.Element<M, never, Html.Events, HTMLSpanElement, 'span'> =>
  h.span
    .class('status')
    .attr('data-kind', kind)
    .attrs(tip(says, about))
    .children(h.span.class('statusText').children(says));
