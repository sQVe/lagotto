import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { Menu } from 'effect/ui/kit';

import { plainButton } from '../controls/button.ts';
import { drawIcon } from '../icons/iconElement.ts';
import { menuCheck } from './menuCheck.ts';
import { tip } from './Tooltip.ts';

interface Option {
  readonly name: string;
  readonly picked: boolean;
  readonly note?: string | undefined;
}

interface Action {
  readonly name: string;
  readonly disabled: boolean;
}

interface OptionMenu<M> {
  readonly label: string;
  /** What the options are for, when the label does not say it. */
  readonly heading?: string;
  /** Says what is picked, for screen readers. */
  readonly description: string;
  /** Says what is picked, below the label in the tooltip. */
  readonly state: string;
  readonly icon: string;
  readonly open: boolean;
  /** Exactly one is picked. Picking another closes the menu. */
  readonly options: readonly Option[];
  /** Turned on and off on their own, below the options. */
  readonly switches?: { readonly heading: string; readonly options: readonly Option[] };
  /** Done once, below the switches. */
  readonly actions?: readonly Action[];
  readonly opened: M;
  readonly closed: M;
  readonly picked: (name: string) => M;
}

const drawHeading = <M>(h: Html.H<M>, heading: string) =>
  h.div.class('menuHeading').attr('aria-hidden', 'true').children(heading);

export const optionMenu = <M>(h: Html.H<M>, menu: OptionMenu<M>): View.Node<M> => {
  const { switches, actions = [] } = menu;
  const turned = switches?.options ?? [];

  return Menu(h, {
    props: {
      open: menu.open,
      side: 'top',
      align: 'end',
      sideOffset: 4,
      items: [
        ...[...menu.options, ...turned].map(({ name, picked }) => ({
          value: name,
          label: name,
          checked: picked,
        })),
        ...actions.map(({ name, disabled }) => ({ value: name, label: name, disabled })),
      ],
    },
    onEmit: {
      RequestedOpen: () => menu.opened,
      RequestedClose: () => menu.closed,
      Picked: ({ value }) => menu.picked(value),
      Highlighted: () => undefined,
      RequestedQuery: () => undefined,
      Settled: () => undefined,
    },
    view: (parts) => {
      const icon = drawIcon(h, menu.icon);

      const trigger = parts
        .trigger({ element: plainButton(h, 'icon') })
        .class('optionMenuButton')
        .attr('aria-label', menu.description)
        .attrs(tip(menu.label, menu.state))
        .children(icon);

      // It shows when it is off too, or it would look like an action.
      const drawSwitch = ({ name }: Option) =>
        parts
          .checkboxItem({ element: h.div, value: name })
          .class('menuItem')
          .children(h.span.class('menuName').children(name), h.span.class('menuSwitch'));

      const drawChoice = ({ name, note }: Option) => {
        const about = note === undefined ? null : h.span.class('menuNote').children(note);

        return parts
          .radioItem({ element: h.div, value: name, closeOnClick: true })
          .class('menuItem')
          .children(h.span.class('menuName').children(name), about, menuCheck(h));
      };

      const choices = parts
        .radioGroup(h.div)
        .attr('aria-label', menu.heading)
        .children(menu.options.map(drawChoice));

      const drawAction = ({ name }: Action) =>
        parts
          .item({ element: h.div, value: name })
          .class('menuItem')
          .children(h.span.class('menuName').children(name));

      const separate = (below: readonly unknown[]) =>
        below.length === 0 ? null : parts.separator(h.div).class('menuSeparator');

      const heading = menu.heading === undefined ? null : drawHeading(h, menu.heading);

      const switchGroup =
        switches &&
        h.div
          .attr('role', 'group')
          .attr('aria-label', switches.heading)
          .children(drawHeading(h, switches.heading), switches.options.map(drawSwitch));

      const popup = parts
        .popup(h.div)
        .class('menu')
        .attr('aria-label', menu.label)
        .children(
          heading,
          choices,
          separate(turned),
          switchGroup ?? null,
          separate(actions),
          actions.map(drawAction),
        );

      return h.div(trigger, parts.positioner(h.div).class('menuPlace').children(popup));
    },
  });
};
