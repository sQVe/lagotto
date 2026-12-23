import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { Checkbox, Input, Popover } from 'effect/ui/kit';

import { button, plainButton } from '../kit/button.ts';
import { drawIcon } from '../kit/iconElement.ts';
import { icons } from '../kit/icons.ts';
import { menuCheck } from '../kit/menuCheck.ts';
import { tip } from '../kit/Tooltip.ts';
import { describeHidden } from './hiding.ts';
import type { HiddenBy } from './hiding.ts';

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
  /** How many of them the places in Settings hide. */
  readonly hiddenBy: typeof HiddenBy.Type;
  readonly opened: M;
  readonly closed: M;
  readonly pickedKind: (kind: string) => M;
  readonly pickedHideViewed: (on: boolean) => M;
  readonly typedOnly: (patterns: string) => M;
  readonly typedHide: (patterns: string) => M;
  readonly pickedSettings: M;
}

export const syntax = 'Patterns as in .gitignore, with commas between';

export const filterMenu = <M>(h: Html.H<M>, menu: FilterMenu<M>): View.Node<M> => {
  const { hidden, total, hiddenBy } = menu;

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
            menuCheck(h),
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

  const elsewhere = [
    { name: 'All repositories', count: hiddenBy.everywhere },
    { name: 'lagotto.json', count: hiddenBy.lagottoFile },
  ].filter(({ count }) => count > 0);

  const drawElsewhere = () =>
    h.div.children(
      h.div.class('menuSeparator'),
      h.p.class('menuHeading').children('Also hidden'),
      elsewhere.map(({ name, count }) =>
        h.p
          .class('filterElsewhere')
          .children(
            h.span.class('menuName').children(name),
            h.span.class('menuNote').children(String(count)),
          ),
      ),
      button(h, 'small', menu.pickedSettings).class('filterSettings').children('Open Settings'),
    );

  return Popover(h, {
    props: { open: menu.open, modal: true, align: 'end', sideOffset: 4 },
    onEmit: {
      RequestedOpen: () => menu.opened,
      RequestedClose: () => menu.closed,
      Settled: () => undefined,
    },
    view: (parts) => {
      const state = hidden === 0 ? 'Showing all files' : describeHidden(hidden, total, hiddenBy);
      const label = hidden === 0 ? 'Filter files' : 'Filter files, ' + state;
      const active = hidden === 0 ? undefined : '';

      const trigger = parts
        .trigger({ element: plainButton(h, 'icon') })
        .class('optionMenuButton')
        .attr('aria-label', label)
        .attrs(tip('Filter files', state))
        .attr('data-active', active)
        .children(drawIcon(h, icons.filter));

      const kinds = menu.kinds.map(({ name, count, picked }) =>
        drawOption(name, { count, checked: picked, toggled: () => menu.pickedKind(name) }),
      );

      const alsoHidden = elsewhere.length > 0 ? drawElsewhere() : null;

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
          // The fields describe their syntax themselves, so a screen reader needs no second text.
          h.p.class('filterHint').attr('aria-hidden', 'true').children('Commas between patterns'),
          alsoHidden,
        );

      const place = parts.positioner(h.div).class('menuPlace').children(popup);
      const portal = parts.portal(h.div);

      return h.div(trigger, portal?.children(place));
    },
  });
};
