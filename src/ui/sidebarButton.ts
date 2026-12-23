import type { Html } from 'effect/ui/html';

import { button } from '../kit/controls/button.ts';
import { drawIcon } from '../kit/icons/iconElement.ts';
import { icons } from '../kit/icons/icons.ts';
import { tip } from '../kit/overlays/Tooltip.ts';
import { commands, keysOf } from './commands.ts';

interface SidebarButton<M> {
  readonly open: boolean;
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

/** Opens and closes the sidebar, and says what the closed one would. */
export const sidebarButton = <M>(
  h: Html.H<M>,
  { open, compared, counted, hiding, partial, pressed }: SidebarButton<M>,
): Html.Element<M, never, Html.Events, HTMLButtonElement, 'button'> => {
  const action = open ? 'Hide sidebar' : 'Show sidebar';
  const count = partial ? [counted + ' shown'] : [];
  const hidden = hiding === undefined ? [] : ['hidden: ' + hiding];
  const state = open ? [] : [compared, ...count, ...hidden];
  const detail = open ? undefined : state.join(' · ');
  const icon = open ? icons.hideSidebar : icons.showSidebar;
  const expanded = open ? 'true' : 'false';
  const marked = partial && !open ? '' : undefined;

  return button(h, 'icon', pressed)
    .class('sidebarButton')
    .attr('aria-label', [action, ...state].join(', '))
    .attr('aria-expanded', expanded)
    .attr('data-marked', marked)
    .attrs(tip(action, detail, keysOf(commands.sidebar)))
    .children(drawIcon(h, icon));
};
