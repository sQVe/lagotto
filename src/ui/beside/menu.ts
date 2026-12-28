import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { Menu } from 'effect/ui/kit';

import { drawIcon } from '../../kit/icons/iconElement.ts';
import { icons } from '../../kit/icons/icons.ts';
import { keyHints } from '../../kit/keyboard/keyHints.ts';
import { commands, keysOf } from '../commands.ts';
import type { Command } from '../commands.ts';
import type { BesideKind } from './beside.ts';

interface Row {
  readonly kind: BesideKind;
  readonly name: string;
  readonly icon: string;
  readonly key: string;
}

interface BesideMenu<M> {
  readonly open: boolean;
  /** What there is to show. */
  readonly offered: readonly BesideKind[];
  readonly closed: M;
  readonly picked: (kind: BesideKind) => M;
}

/** The letters are those of the commands about the same things, so there are no new ones to learn. */
export const besideRows: readonly Row[] = [
  { kind: 'comments', name: 'Comments', icon: icons.comments, key: commands.comment.key },
  { kind: 'search', name: 'Last search', icon: icons.search, key: commands.search.key },
  { kind: 'names', name: 'Last definition and uses', icon: icons.code, key: commands.names.key },
  { kind: 'file', name: 'Last file', icon: icons.file, key: commands.openBeside.key },
];

const place = 'besideMenuPlace';

/** The short list of what can be beside the diff, at the edge where that opens. */
export const besideMenu = <M>(
  h: Html.H<M>,
  { open, offered, closed, picked }: BesideMenu<M>,
): View.Node<M> => {
  const items = besideRows.map(({ kind, name }) => ({
    value: kind,
    label: name,
    disabled: !offered.includes(kind),
  }));

  return Menu(h, {
    props: {
      open,
      openMethod: 'keyboard',
      items,
      anchor: place,
      side: 'left',
      align: 'start',
      collisionPadding: 0,
    },
    onEmit: {
      RequestedOpen: () => undefined,
      RequestedClose: () => closed,
      Picked: ({ value }) => {
        const row = besideRows.find(({ kind }) => kind === value);

        return row && picked(row.kind);
      },
      Highlighted: () => undefined,
      RequestedQuery: () => undefined,
      Settled: () => undefined,
    },
    view: (parts) => {
      const drawRow = ({ kind, name, icon, key }: Row) => {
        const letter: Command = { name, key, modified: false };

        return parts
          .item({ element: h.div, value: kind })
          .class('menuItem', 'besideMenuItem')
          .attr('aria-label', name)
          .children(
            drawIcon(h, icon),
            keyHints(h, keysOf(letter)),
            h.span.class('besideMenuName').children(name),
          );
      };

      const popup = parts
        .popup(h.div)
        .class('menu', 'besideMenu')
        .attr('aria-label', commands.besideMenu.name)
        .children(besideRows.map(drawRow));

      return h.div.children(
        h.div.attr('id', place).class(place),
        parts.positioner(h.div).class('menuPlace').children(popup),
      );
    },
  });
};
