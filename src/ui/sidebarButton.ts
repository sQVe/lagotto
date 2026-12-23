import type { Html } from 'effect/ui/html';

import { button } from '../kit/button.ts';
import { icons } from '../kit/icons.ts';
import { tip } from '../kit/Tooltip.ts';
import { commands, keysOf } from './commands.ts';

interface SidebarButton<M> {
  readonly open: boolean;
  /** Which branches the review compares. */
  readonly compared: string;
  /** How many files the review shows. */
  readonly counted: string;
  /** Whether some files are left out. */
  readonly filtering: boolean;
  readonly pressed: M;
}

/** What a press does while the sidebar is open or closed. */
export const sidebarAction = (open: boolean): string => (open ? 'Hide sidebar' : 'Show sidebar');

/** Opens and closes the sidebar, and says what the closed one would. */
export const sidebarButton = <M>(
  h: Html.H<M>,
  { open, compared, counted, filtering, pressed }: SidebarButton<M>,
): Html.Element<M, never, Html.Events, HTMLButtonElement, 'button'> => {
  const action = sidebarAction(open);
  const count = filtering ? [counted + ' shown'] : [];
  const state = open ? [] : [compared, ...count];
  const detail = open ? undefined : state.join(' · ');
  const expanded = open ? 'true' : 'false';
  const marked = filtering && !open ? '' : undefined;

  return button(h, 'icon', pressed)
    .class('sidebarButton')
    .attr('aria-label', [action, ...state].join(', '))
    .attr('aria-expanded', expanded)
    .attr('data-marked', marked)
    .attrs(tip(action, detail, keysOf(commands.sidebar)))
    .children(
      h.svg
        .attr('viewBox', '0 0 16 16')
        .attr('aria-hidden', 'true')
        .children(h.path.attr('d', icons.sidebar)),
    );
};
