import type { Html } from 'effect/ui/html';

interface Select<A extends string | number, M> {
  readonly id: string;
  readonly label: string;
  readonly value: A;
  readonly options: readonly (readonly [value: A, name: string])[];
  readonly picked: (value: A) => M;
}

export const select = <A extends string | number, M>(
  h: Html.H<M>,
  { id, label, value, options, picked }: Select<A, M>,
): Html.Element<M, never, Html.EventsOf<'select'>, HTMLSelectElement, 'select'> =>
  h.select
    .class('select')
    .attr('id', id)
    .attr('aria-label', label)
    .value(String(value))
    .on('change', (chosen) => {
      const option = options.find(([other]) => String(other) === chosen.value);

      return option && picked(option[0]);
    })
    .children(
      // Drawn in place of the name of the picked option, so that a long one can be cut short.
      h.button.children(
        h.span.class('selectShown').children(options.find(([other]) => other === value)?.[1] ?? ''),
      ),
      options.map(([other, name]) => h.option.attr('value', String(other)).children(name)),
    );
