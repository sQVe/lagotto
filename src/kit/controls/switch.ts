import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { Switch } from 'effect/ui/kit';

interface SwitchControl<M> {
  readonly id: string;
  readonly label: string;
  readonly on: boolean;
  readonly turned: (on: boolean) => M;
  readonly disabled?: boolean;
}

export const switchControl = <M>(
  h: Html.H<M>,
  { id, label, on, turned, disabled = false }: SwitchControl<M>,
): View.Content<M> =>
  Switch(h, {
    props: { checked: on, disabled },
    onToggle: ({ checked }) => turned(checked),
    view: (parts) =>
      parts
        .root(h.button)
        .class('switch')
        .attr('id', id)
        .attr('aria-label', label)
        .children(parts.thumb(h.span).class('switchThumb')),
  });
