import type { Html } from 'effect/ui/html';

interface Hint {
  readonly keys: readonly string[];
  readonly action: string;
}

interface Dialog<M> {
  readonly label: string;
  readonly open: boolean;
  readonly closed: M;
}

/** A dialog over the page. Escape or a click outside closes it, so it needs no button for that. */
export const dialog = <M>(
  h: Html.H<M>,
  { label, open, closed }: Dialog<M>,
): Html.Element<M, never, Html.EventsOf<'dialog'>, HTMLDialogElement, 'dialog'> =>
  h.dialog
    .class('dialog')
    .modal(open)
    .attr('closedby', 'any')
    .attr('aria-label', label)
    .on('cancel', closed);

/** The bar at the bottom of a dialog that says what its keys do. */
export const dialogFooter = <M>(
  h: Html.H<M>,
  hints: readonly Hint[],
): Html.Element<M, never, Html.Events, HTMLElement, 'footer'> =>
  h.footer.class('dialogFooter').children(
    [...hints, { keys: ['Esc'], action: 'Close' }].map(({ keys, action }) =>
      h.span.class('dialogHint').children(
        keys.map((key) => h.kbd.class('dialogKey').children(key)),
        action,
      ),
    ),
  );
