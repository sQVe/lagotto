import type { Html } from 'effect/ui/html';

/** The keys to press together, each drawn as a key. */
export const keyHints = <M>(
  h: Html.H<M>,
  keys: readonly string[],
): Html.Element<M, never, Html.Events, HTMLSpanElement, 'span'> =>
  h.span.class('keyHints').children(keys.map((key) => h.kbd.class('keyHint').children(key)));
