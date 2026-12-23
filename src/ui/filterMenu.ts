import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { Checkbox, Input, Popover } from 'effect/ui/kit';

import { plainButton } from '../kit/button.ts';
import { icons } from '../kit/icons.ts';
import { plural } from '../kit/plural.ts';
import { tip } from '../kit/Tooltip.ts';

interface FilterMenu<M> {
  readonly open: boolean;
  readonly kinds: readonly {
    readonly name: string;
    readonly count: number;
    readonly picked: boolean;
  }[];
  readonly hideViewed: boolean;
  /** How many files are viewed. */
  readonly viewed: number;
  readonly only: string;
  readonly hide: string;
  /** How many files the filter hides, of how many. */
  readonly hidden: number;
  readonly total: number;
  readonly opened: M;
  readonly closed: M;
  readonly pickedKind: (kind: string) => M;
  readonly pickedHideViewed: (on: boolean) => M;
  readonly typedOnly: (patterns: string) => M;
  readonly typedHide: (patterns: string) => M;
}

/** Says how many files a filter hides. */
export const describeHidden = (hidden: number, total: number): string =>
  `${hidden} of ${plural(total, 'file')} hidden`;

const syntax = 'Patterns as in .gitignore, with commas between';

/** The button that opens what the files are filtered by. */
export const filterMenu = <M>(h: Html.H<M>, menu: FilterMenu<M>): View.Node<M> => {
  const { hidden, total } = menu;

  const drawOption = (
    name: string,
    option: { count: number; checked: boolean; toggled: (checked: boolean) => M },
  ) =>
    Checkbox(h, {
      key: name,
      props: { checked: option.checked },
      onEmit: { Toggled: ({ checked }) => option.toggled(checked) },
      view: (parts) =>
        parts
          .root(h.button)
          .class('menuItem', 'filterOption')
          .children(
            h.span.class('menuName').children(name),
            h.span.class('menuNote').children(String(option.count)),
          ),
    });

  const drawField = (field: {
    name: string;
    about: string;
    example: string;
    value: string;
    typed: (value: string) => M;
  }) =>
    h.label.class('filterField').children(
      field.name,
      Input(h, {
        props: { value: field.value },
        onUpdate: ({ value }) => field.typed(value),
      })
        .class('filterPatterns')
        .attr('type', 'text')
        .attr('placeholder', field.example)
        .attr('aria-description', syntax)
        .attr('autocomplete', 'off')
        .attr('autocapitalize', 'off')
        .attr('spellcheck', 'false')
        .attrs(tip(field.about, syntax)),
    );

  return Popover(h, {
    props: { open: menu.open, modal: true, align: 'end', sideOffset: 4 },
    onEmit: {
      RequestedOpen: () => menu.opened,
      RequestedClose: () => menu.closed,
      Settled: () => undefined,
    },
    view: (parts) => {
      const state = hidden === 0 ? 'Showing all files' : describeHidden(hidden, total);
      const label = hidden === 0 ? 'Filter files' : 'Filter files, ' + state;
      const active = hidden === 0 ? undefined : '';

      const trigger = parts
        .trigger({ element: plainButton(h, 'icon') })
        .class('optionMenuButton')
        .attr('aria-label', label)
        .attrs(tip('Filter files', state))
        .attr('data-active', active)
        .children(
          h.svg
            .attr('viewBox', '0 0 16 16')
            .attr('aria-hidden', 'true')
            .children(h.path.attr('d', icons.filter)),
        );

      const kinds = menu.kinds.map(({ name, count, picked }) =>
        drawOption(name, { count, checked: picked, toggled: () => menu.pickedKind(name) }),
      );

      const popup = parts
        .popup(h.div)
        .class('menu', 'filterMenu')
        .attr('aria-label', 'Filter files')
        .children(
          h.div
            .class('filterKinds')
            .attr('role', 'group')
            .attr('aria-label', 'Show only these kinds')
            .children(kinds),
          h.div.class('menuSeparator'),
          drawOption('Hide viewed files', {
            count: menu.viewed,
            checked: menu.hideViewed,
            toggled: menu.pickedHideViewed,
          }),
          h.div.class('menuSeparator'),
          drawField({
            name: 'Only',
            about: 'Show only the files that match',
            example: 'src/ui/',
            value: menu.only,
            typed: menu.typedOnly,
          }),
          drawField({
            name: 'Hide',
            about: 'Hide the files that match',
            example: '*.snap, docs/',
            value: menu.hide,
            typed: menu.typedHide,
          }),
        );

      const place = parts.positioner(h.div).class('menuPlace').children(popup);
      const portal = parts.portal(h.div);

      return h.div(trigger, portal?.children(place));
    },
  });
};
