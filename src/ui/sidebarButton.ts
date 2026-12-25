import type { Html } from 'effect/ui/html';

import { button } from '../kit/controls/button.ts';
import { drawIcon } from '../kit/icons/iconElement.ts';
import { icons } from '../kit/icons/icons.ts';
import { tip } from '../kit/overlays/Tooltip.ts';
import { commands, keysOf } from './commands.ts';

interface SidebarButton<M> {
  /** Which branches the review compares. */
  readonly compared: string;
  /** How many files the review shows. */
  readonly counted: string;
  /** What hides files, when that is not only the filter. */
  readonly hiding: string | undefined;
  /** A filter or search has hidden some files. */
  readonly partial: boolean;
  readonly pressed: M;
}

/** Opens the closed sidebar, and says what it would. */
export const sidebarButton = <M>(
  h: Html.H<M>,
  { compared, counted, hiding, partial, pressed }: SidebarButton<M>,
): Html.Element<M, never, Html.Events, HTMLButtonElement, 'button'> => {
  const action = 'Show sidebar';
  const count = partial ? [counted + ' shown'] : [];
  const hidden = hiding === undefined ? [] : ['hidden: ' + hiding];
  const state = [compared, ...count, ...hidden];
  const marked = partial ? '' : undefined;

  return button(h, 'icon', pressed)
    .class('sidebarButton')
    .attr('aria-label', [action, ...state].join(', '))
    .attr('data-marked', marked)
    .attrs(tip(action, state.join(' · '), keysOf(commands.sidebar)))
    .children(drawIcon(h, icons.showSidebar));
};
