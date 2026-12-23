import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { Menu } from 'effect/ui/kit';

import { plainButton } from './button.ts';
import { tip } from './Tooltip.ts';

interface Option {
  readonly name: string;
  readonly picked: boolean;
  /** Said in small text after the name. */
  readonly note?: string | undefined;
}

interface Action {
  readonly name: string;
  /** Dims the action while it would do nothing. */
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
  /** Marks the button while the options change what is shown. */
  readonly active?: boolean;
  /** Pick any number of options, or exactly one, which also closes the menu. */
  readonly several: boolean;
  readonly open: boolean;
  readonly options: readonly Option[];
  /** Turned on and off on their own, below the options. */
  readonly switches?: readonly Option[];
  /** Done once, below the switches. */
  readonly actions?: readonly Action[];
  readonly opened: M;
  readonly closed: M;
  readonly picked: (name: string) => M;
}

const drawText = <M>(h: Html.H<M>, { name, note }: Option) => [
  h.span.class('menuName').children(name),
  note === undefined ? null : h.span.class('menuNote').children(note),
];

/** An icon button that opens a list of options to check. */
export const optionMenu = <M>(h: Html.H<M>, menu: OptionMenu<M>): View.Node<M> => {
  const { switches = [], actions = [] } = menu;

  return Menu(h, {
    props: {
      open: menu.open,
      align: 'end',
      sideOffset: 4,
      items: [
        ...[...menu.options, ...switches].map(({ name, picked }) => ({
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
      const icon = h.svg
        .class('optionMenuIcon')
        .attr('viewBox', '0 0 16 16')
        .attr('aria-hidden', 'true')
        .children(h.path.attr('d', menu.icon));

      const active = menu.active === true ? '' : undefined;

      const trigger = parts
        .trigger({ element: plainButton(h, 'icon') })
        .class('optionMenuButton')
        .attr('aria-label', menu.description)
        .attrs(tip(menu.label, menu.state))
        .attr('data-active', active)
        .children(icon);

      const drawSwitch = (option: Option) =>
        parts
          .checkboxItem({ element: h.div, value: option.name })
          .class('menuItem')
          .children(drawText(h, option));

      const drawChoice = (option: Option) =>
        parts
          .radioItem({ element: h.div, value: option.name, closeOnClick: true })
          .class('menuItem')
          .children(drawText(h, option));

      const drawOption = menu.several ? drawSwitch : drawChoice;
      const items = menu.options.map(drawOption);

      const content = menu.several
        ? items
        : parts.radioGroup(h.div).attr('aria-label', menu.heading).children(items);

      const drawAction = ({ name }: Action) =>
        parts
          .item({ element: h.div, value: name })
          .class('menuItem')
          .children(h.span.class('menuName').children(name));

      const separate = (below: readonly unknown[]) =>
        below.length === 0 ? null : parts.separator(h.div).class('menuSeparator');

      const heading =
        menu.heading === undefined
          ? null
          : h.div.class('menuHeading').attr('aria-hidden', 'true').children(menu.heading);

      const popup = parts
        .popup(h.div)
        .class('menu')
        .attr('aria-label', menu.label)
        .children(
          heading,
          content,
          separate(switches),
          switches.map(drawSwitch),
          separate(actions),
          actions.map(drawAction),
        );

      return h.div(trigger, parts.positioner(h.div).class('menuPlace').children(popup));
    },
  });
};
