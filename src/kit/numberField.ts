import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { NumberField } from 'effect/ui/kit';

import { plainButton } from './button.ts';

interface NumberControl<M> {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly changed: (value: number) => M;
}

/** Picks a whole number, by typing it or one step at a time. */
export const numberField = <M>(
  h: Html.H<M>,
  { id, label, value, min, max, changed }: NumberControl<M>,
): View.Content<M> =>
  NumberField(h, {
    props: { value, min, max, smallStep: 1, format: { maximumFractionDigits: 0 } },
    onEmit: {
      // What is typed can still be empty, or a fraction.
      Updated: ({ value: next }) => (next === null ? undefined : changed(Math.round(next))),
      Committed: () => undefined,
    },
    view: (parts) => {
      const smaller = plainButton(h, 'icon').attr('aria-label', 'Smaller');
      const larger = plainButton(h, 'icon').attr('aria-label', 'Larger');
      const input = h.input.class('numberInput').attr('id', id).attr('aria-label', label);
      const decrement = parts.decrement({ element: smaller }).children('−');
      const increment = parts.increment({ element: larger }).children('+');

      return parts
        .root(h.div)
        .class('numberField')
        .children(decrement, parts.input(input), increment);
    },
  });
