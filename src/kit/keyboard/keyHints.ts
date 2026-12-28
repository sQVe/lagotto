import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';

import { drawIcon } from '../icons/iconElement.ts';
import { icons } from '../icons/icons.ts';

/** Only keys whose symbol most people know. */
const symbols = new Map([
  ['Enter', icons.enter],
  ['Backspace', icons.backspace],
  ['Shift', icons.shift],
]);

/** What is written on a key: its symbol, with the name for screen readers, or else its name. */
export const drawKey = <M>(h: Html.H<M>, key: string): View.Input<M> => {
  const symbol = symbols.get(key);

  return symbol === undefined
    ? key
    : [drawIcon(h, symbol).class('keySymbol'), h.span.class('keyName').children(key)];
};

const letter = /^[\p{L}/?]$/u;

/** The keys to press together, each drawn as a key. Letters alone hide while they are turned off. */
export const keyHints = <M>(
  h: Html.H<M>,
  keys: readonly string[],
): Html.Element<M, never, Html.Events, HTMLSpanElement, 'span'> => {
  const isLetter = keys.every((key) => key === 'Shift' || letter.test(key));
  const mark = isLetter ? '' : undefined;

  return h.span
    .class('keyHints')
    .attr('data-letters', mark)
    .children(keys.map((key) => h.kbd.class('keyHint').children(drawKey(h, key))));
};
