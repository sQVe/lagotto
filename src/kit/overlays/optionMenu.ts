import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { Menu } from 'effect/ui/kit';

import { plainButton } from '../controls/button.ts';
import { drawIcon } from '../icons/iconElement.ts';
import { menuCheck } from './menuCheck.ts';
import { namedMenuGroup } from './menuGroup.ts';
import { tip } from './Tooltip.ts';

interface Named {
  readonly name: string;
  /** Shown instead of the name, when the name of the group says the rest. */
  readonly short?: string;
}

type Option =
  /** Exactly one of its group is picked. Picking another closes the menu. */
  | (Named & {
      readonly kind: 'choice';
      readonly picked: boolean;
      readonly note?: string | undefined;
    })
  /** Turned on and off on its own. */
  | (Named & { readonly kind: 'switch'; readonly picked: boolean })
  /** Done once. */
  | (Named & { readonly kind: 'action'; readonly disabled: boolean });

interface OptionGroup {
  readonly name: string;
  readonly options: readonly Option[];
}

interface OptionMenu<M> {
  readonly label: string;
  /** Says what is picked, for screen readers. */
  readonly description: string;
  /** Says what is picked, below the label in the tooltip. */
  readonly state: string;
  readonly icon: string;
  readonly open: boolean;
  readonly groups: readonly OptionGroup[];
  readonly opened: M;
  readonly closed: M;
  /** It is gone, and the page takes keys again. */
  readonly left: M;
  readonly picked: (name: string) => M;
}

/** What the kit needs to know about a row. */
const describeItem = (option: Option) => {
  // Typing goes by the name on screen.
  const item = { value: option.name, label: option.short ?? option.name };

  return option.kind === 'action'
    ? { ...item, disabled: option.disabled }
    : { ...item, checked: option.picked };
};

export const optionMenu = <M>(h: Html.H<M>, menu: OptionMenu<M>): View.Node<M> => {
  return Menu(h, {
    props: {
      open: menu.open,
      side: 'top',
      align: 'end',
      sideOffset: 4,
      items: menu.groups.flatMap(({ options }) => options.map(describeItem)),
    },
    onEmit: {
      RequestedOpen: () => menu.opened,
      RequestedClose: () => menu.closed,
      Picked: ({ value }) => menu.picked(value),
      Highlighted: () => undefined,
      RequestedQuery: () => undefined,
      Settled: ({ open }) => (open ? undefined : menu.left),
    },
    view: (parts) => {
      const icon = drawIcon(h, menu.icon);

      const trigger = parts
        .trigger({ element: plainButton(h, 'icon') })
        .class('optionMenuButton')
        .attr('aria-label', menu.description)
        .attrs(tip(menu.label, menu.state))
        .children(icon);

      const drawName = ({ name, short = name }: Named) => h.span.class('menuName').children(short);

      const drawOption = (option: Option) => {
        const { name, short } = option;
        const spoken = short === undefined ? undefined : name;

        if (option.kind === 'action') {
          return parts
            .item({ element: h.div, value: name })
            .class('menuItem')
            .attr('aria-label', spoken)
            .children(drawName(option));
        }

        if (option.kind === 'switch') {
          // It shows when it is off too, or it would look like an action.
          return parts
            .checkboxItem({ element: h.div, value: name })
            .class('menuItem')
            .attr('aria-label', spoken)
            .children(drawName(option), h.span.class('menuSwitch'));
        }

        const about =
          option.note === undefined ? null : h.span.class('menuNote').children(option.note);

        return parts
          .radioItem({ element: h.div, value: name, closeOnClick: true })
          .class('menuItem')
          .attr('aria-label', spoken)
          .children(drawName(option), about, menuCheck(h));
      };

      const drawGroup = ({ name, options }: OptionGroup) => {
        const isChoice = options.some(({ kind }) => kind === 'choice');
        const rows = isChoice ? parts.radioGroup(h.div) : h.div;

        return namedMenuGroup(h, name, rows.children(options.map(drawOption)));
      };

      const popup = parts
        .popup(h.div)
        .class('menu')
        .attr('aria-label', menu.label)
        .children(menu.groups.map(drawGroup));

      return h.div(trigger, parts.positioner(h.div).class('menuPlace').children(popup));
    },
  });
};
