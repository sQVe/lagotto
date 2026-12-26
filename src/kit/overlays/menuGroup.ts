import type { Html } from 'effect/ui/html';

type Division<M> = Html.Element<M, never, Html.Events, HTMLDivElement, 'div'>;

/**
 * Rows of a menu with their name beside the first one. The rows carry the name for screen readers.
 * Either all groups of a menu have a name, or none.
 */
export const namedMenuGroup = <M>(h: Html.H<M>, name: string, rows: Division<M>): Division<M> => {
  const heading = h.div.class('menuGroupName').attr('aria-hidden', 'true').children(name);
  const named = rows.attr('role', 'group').attr('aria-label', name);

  return h.div.class('menuGroup', 'menuNamedGroup').children(heading, named);
};
