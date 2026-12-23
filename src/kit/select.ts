import type { Html } from 'effect/ui/html';

interface Select<A extends string, M> {
  readonly id: string;
  readonly label: string;
  readonly value: A;
  readonly options: readonly (readonly [value: A, name: string])[];
  readonly picked: (value: A) => M;
}

/** Picks one of a few values. */
export const select = <A extends string, M>(
  h: Html.H<M>,
  { id, label, value, options, picked }: Select<A, M>,
): Html.Element<M, never, Html.EventsOf<'select'>, HTMLSelectElement, 'select'> =>
  h.select
    .class('select')
    .attr('id', id)
    .attr('aria-label', label)
    .value(value)
    .on('change', (chosen) => {
      const option = options.find(([other]) => other === chosen.value);

      return option && picked(option[0]);
    })
    .children(options.map(([other, name]) => h.option.attr('value', other).children(name)));
