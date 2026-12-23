import type { Html } from 'effect/ui/html';

import { drawIcon } from './iconElement.ts';
import { icons } from './icons.ts';

/** Shows at the end of a menu row while the row is checked. */
export const menuCheck = <M>(h: Html.H<M>): Html.SvgElement<M, never, SVGSVGElement, 'svg'> =>
  drawIcon(h, icons.check).class('menuCheck');
