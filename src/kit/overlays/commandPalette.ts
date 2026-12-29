import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { Autocomplete } from 'effect/ui/kit';

import { drawStatus } from '../controls/status.ts';
import type { Status } from '../controls/status.ts';
import { drawIcon } from '../icons/iconElement.ts';
import { icons } from '../icons/icons.ts';
import { keyHints } from '../keyboard/keyHints.ts';
import type { MenuAttributes } from './contextMenu.ts';
import { dialog, dialogFooter } from './dialog.ts';
import { IgnoreHeldEnter } from './heldEnter.ts';
import { RestPointer } from './restingPointer.ts';
import { tip } from './Tooltip.ts';

interface PaletteCommand<M> {
  /** Identifies the command, so keep it unique in its group. */
  readonly label: string;
  /** Unique in the whole list. A chosen row with one stays chosen when its group changes. */
  readonly id?: string;
  /** Shown instead of the label. */
  readonly name?: string;
  /** What the tooltip of such a row says instead of the label. */
  readonly whole?: string;
  readonly note?: string;
  /** Whether a long name must leave room for the note. */
  readonly keepsNote?: boolean;
  /** The letters to mark, because typing found them, counted in whole characters. */
  readonly marks?: { readonly name: readonly number[]; readonly note: readonly number[] };
  readonly icon: string;
  /** What a dot in place of the icon says. */
  readonly mark?: string;
  readonly status?: Status | undefined;
  readonly detail?: string | undefined;
  /** A number with an icon, and what it says in words. */
  readonly count?: { readonly icon: string; readonly number: number; readonly says: string };
  /** Keeps its room in the row while it is empty, so that the row stays still once it is known. */
  readonly aside?: string;
  /** Marks an option that is in effect now. */
  readonly current?: boolean;
  /** Marks a command that opens another list. */
  readonly opens?: boolean;
  readonly keys?: readonly string[];
  readonly disabled?: boolean;
  /** Its right-click menu. */
  readonly menu?: MenuAttributes | undefined;
  readonly message: M;
}

export interface PaletteGroup<M> {
  readonly name: string;
  /** What a click on the name does, and what the name says it does. */
  readonly picked?: { readonly message: M; readonly says: string };
  /** The right-click menu of the name. */
  readonly menu?: MenuAttributes | undefined;
  readonly commands: readonly PaletteCommand<M>[];
}

interface Palette<M> {
  readonly label: string;
  readonly searches: string;
  /** Shown when nothing matches. */
  readonly nothing: string;
  /** What came of the last pick, for as long as the reader stays here. */
  readonly says?: string | undefined;
  readonly open: boolean;
  /** Keeps the content while the closed dialog fades out. */
  readonly drawn: boolean;
  /** Starts at the first row again when this changes, even while the content is still drawn. */
  readonly opening?: number;
  readonly query: string;
  /** What typing found, with the best match first. */
  readonly groups: readonly PaletteGroup<M>[];
  /** Shows the names of the groups beside their rows, not above them. */
  readonly inColumn: boolean;
  readonly typed: (query: string) => M;
  readonly closed: M;
  /** Enter while there is nothing to pick yet. */
  readonly entered?: M | undefined;
  /** Leaves an inner list. */
  readonly back: M | undefined;
  /** The window's right-click menu, which nobody can use outside an open dialog. */
  readonly rightClick?: View.Node<M> | null;
  /** What just happened, below the list. */
  readonly notice?: View.Input<M>;
}

// Every row is in the page, so a review of thousands of files would open slowly.
export const mostRows = 100;

// The kit reports no pick when the label equals the typed text. A field cannot hold a line break, so
// with one in front they always differ.
const pickMark = '\n';

/** Two groups can share a name, such as a project called Recent. */
const keyGroups = <M>(groups: readonly PaletteGroup<M>[]) =>
  groups.map((group, index) => {
    const isTaken = groups.slice(0, index).some(({ name }) => name === group.name);

    return { ...group, key: isTaken ? group.name + '\n' + index : group.name };
  });

export const commandPalette = <M>(
  h: Html.H<M>,
  palette: Palette<M>,
): Html.Element<M, never, Html.EventsOf<'dialog'>, HTMLDialogElement, 'dialog'> => {
  const { back } = palette;

  const drawPaletteIcon = (path: string) => drawIcon(h, path).class('paletteIcon');

  const drawText = (text: string, marks: readonly number[] = []) => {
    const marked = new Set(marks);
    const letters = Array.from(text);

    return marks.length === 0
      ? text
      : letters.map((letter, index) => (marked.has(index) ? h.mark.children(letter) : letter));
  };

  const drawDetail = (command: PaletteCommand<M>) => {
    const { detail, keys, current, opens, count, aside } = command;
    const marker = current === true ? h.span.class('paletteCurrent').children('Current') : null;
    const hint = keys ? keyHints(h, keys) : null;
    const arrow = opens === true ? drawPaletteIcon(icons.next) : null;

    const counted =
      count === undefined
        ? null
        : h.span
            .class('paletteCount')
            .attr('role', 'img')
            .attr('aria-label', count.says)
            .attrs(tip(count.says))
            .children(drawIcon(h, count.icon).class('paletteCountIcon'), String(count.number));

    const going = command.status === undefined ? null : drawStatus(h, command.status);
    const beside = aside === undefined ? null : h.span.class('paletteAside').children(aside);
    const isAlone = [going, counted, beside].every((part) => part === null);

    // The text keeps its width next to others, so that those are in line.
    const said = isAlone ? detail : h.span.class('paletteSaid').children(detail);

    return h.span
      .class('paletteDetail')
      .children(marker, going, counted, beside, said, hint, arrow);
  };

  const drawRow = (command: PaletteCommand<M>) => {
    const { label, name = label, note = '', keepsNote, marks, icon, mark } = command;
    const kept = keepsNote === true ? '' : undefined;

    const start =
      mark === undefined
        ? drawPaletteIcon(icon)
        : h.span.class('paletteMark').attr('role', 'img').attr('aria-label', mark).attrs(tip(mark));

    return [
      start,
      h.span.class('paletteName').children(drawText(name, marks?.name)),
      note === ''
        ? null
        : h.span.class('paletteNote').attr('data-kept', kept).children(drawText(note, marks?.note)),
      drawDetail(command),
    ];
  };

  const search = () => {
    const keyed = keyGroups(palette.groups);

    const matches = keyed.flatMap(({ key, commands }) =>
      commands.map((command) => ({
        ...command,
        group: key,
        id: command.id ?? key + '\n' + command.label,
      })),
    );

    const found = matches.slice(0, mostRows);
    const hidden = matches.length - found.length;
    const commands = new Map(found.map((command) => [command.id, command]));
    const headings = new Map(keyed.map((group) => [group.key, group]));

    const drawHeading = (key: string) => {
      const { name = key, picked } = headings.get(key) ?? {};

      return picked === undefined
        ? name
        : h.button
            .class('paletteHeadingButton')
            .attr('type', 'button')
            .attr('tabindex', '-1')
            .attrs(tip(picked.says))
            .on('click', () => picked.message)
            .children(name);
    };

    return Autocomplete(h, {
      props: {
        // An inline list always shows. While open, it would keep Escape from closing the dialog.
        open: false,
        inline: true,
        autoHighlight: 'always',
        keepHighlight: true,
        filter: 'none',
        value: palette.query,
        items: found.map(({ id, group, disabled }) => ({
          value: id,
          label: pickMark + id,
          group,
          disabled,
        })),
      },
      onEmit: {
        Updated: ({ value, reason }) =>
          reason === 'item-press'
            ? commands.get(value.slice(pickMark.length))?.message
            : palette.typed(value),
        RequestedOpen: () => undefined,
        RequestedClose: () => undefined,
        Highlighted: () => undefined,
        Settled: () => undefined,
      },
      view: (parts) => {
        const drawItem = (value: string) => {
          const command = commands.get(value);
          const cutOff = command?.name === undefined ? {} : tip(command.whole ?? command.label);

          return command === undefined
            ? null
            : parts
                .item({ element: h.div, value })
                .class('paletteItem')
                .attrs({ ...cutOff, ...command.menu })
                .children(drawRow(command));
        };

        const groups = parts.groups.map(({ key = '', items }) =>
          parts
            .group({ element: h.div, group: key })
            .class('paletteGroup')
            .children(
              parts
                .groupLabel({ element: h.div, group: key })
                .class('paletteHeading')
                .attrs(headings.get(key)?.menu ?? {})
                // The field keeps the focus, so that the reader can type on.
                .on('mousedown', () => undefined, { preventDefault: 'always' })
                .children(drawHeading(key)),
              items.map(({ value }) => drawItem(value)),
            ),
        );

        const more =
          hidden === 0
            ? null
            : h.p.class('paletteMore').children(hidden + ' more. Type to find them.');

        const listClasses = palette.inColumn ? ['paletteList', 'paletteColumn'] : ['paletteList'];

        const field = h.div.class('paletteField').children(
          drawPaletteIcon(icons.search),
          parts
            .input(h.input)
            .class('paletteInput')
            .attr('aria-label', palette.searches)
            .attr('placeholder', palette.searches + '…')
            .attr('autocomplete', 'off')
            .attr('spellcheck', 'false')
            .on('keydown', ({ key, repeat, composing }) => {
              const editing = repeat || composing || palette.query !== '';

              if (key === 'Enter') {
                return composing || repeat ? undefined : palette.entered;
              }

              return key === 'Backspace' && !editing ? back : undefined;
            }),
        );

        return h.div.onMount(RestPointer({})).children(
          field,
          parts.empty(h.div).class('paletteEmpty').children(palette.nothing),
          parts
            .list(h.div)
            .class(...listClasses)
            .onMount(IgnoreHeldEnter({}))
            .children(groups),
          more,
          h.p
            .class('paletteSays')
            .attr('role', 'status')
            .children(palette.says ?? null),
        );
      },
    });
  };

  const footer = () => {
    const backHint = back === undefined ? [] : [{ keys: ['Backspace'], action: 'Back' }];

    const runs = palette.groups.some(({ commands }) => commands.length > 0);

    const hints = [
      { keys: ['↑', '↓'], action: 'Navigate' },
      ...(runs ? [{ keys: ['Enter'], action: 'Select' }] : []),
      ...backHint,
    ];

    return dialogFooter(h, hints);
  };

  const { opening = 0 } = palette;
  const content = palette.drawn ? h.div.key(String(opening)).children(search()) : null;
  const hints = palette.drawn ? footer() : null;

  const { notice = null, rightClick = null } = palette;

  const said = notice === null ? null : h.div.class('paletteNotice').children(notice);

  return dialog(h, palette).class('palette').children(content, said, hints, rightClick);
};
