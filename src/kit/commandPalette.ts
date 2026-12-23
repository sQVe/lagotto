import type { Html } from 'effect/ui/html';
import { Autocomplete } from 'effect/ui/kit';

import { icons } from './icons.ts';
import { keyHints } from './keyHints.ts';
import { tip } from './Tooltip.ts';

interface PaletteCommand<M> {
  /** Identifies the command, so keep it unique in its group. */
  readonly label: string;
  /** Shown instead of the label. */
  readonly name?: string;
  /** Follows the name quietly. */
  readonly note?: string;
  /** The letters to mark, because typing found them, counted in whole characters. */
  readonly marks?: { readonly name: readonly number[]; readonly note: readonly number[] };
  readonly icon: string;
  readonly detail?: string | undefined;
  /** Marks an option that is in effect now. */
  readonly current?: boolean;
  /** Marks a command that opens another list. */
  readonly opens?: boolean;
  readonly keys?: readonly string[];
  /** Dims the command while it would do nothing. */
  readonly disabled?: boolean;
  /** Without one, the row is only there to read. */
  readonly message?: M;
}

export interface PaletteGroup<M> {
  readonly name: string;
  readonly commands: readonly PaletteCommand<M>[];
}

interface Palette<M> {
  readonly label: string;
  /** Says what the field searches. */
  readonly searches: string;
  /** Shown when nothing matches. */
  readonly nothing: string;
  readonly open: boolean;
  /** Keeps the content while the closed dialog fades out. */
  readonly drawn: boolean;
  readonly query: string;
  /** What typing found, with the best match first. */
  readonly groups: readonly PaletteGroup<M>[];
  readonly typed: (query: string) => M;
  readonly closed: M;
  /** Leaves an inner list. */
  readonly back: M | undefined;
}

// Every row is in the page, so a review of thousands of files would open slowly.
const mostRows = 100;

// The kit reports no pick when the label equals the typed text. A field cannot hold a line break, so
// with one in front they always differ.
const pickMark = '\n';

/** A dialog that searches and runs commands. */
export const commandPalette = <M>(
  h: Html.H<M>,
  palette: Palette<M>,
): Html.Element<M, never, Html.EventsOf<'dialog'>, HTMLDialogElement, 'dialog'> => {
  const { back } = palette;

  const drawIcon = (path: string) =>
    h.svg
      .class('paletteIcon')
      .attr('viewBox', '0 0 16 16')
      .attr('aria-hidden', 'true')
      .children(h.path.attr('d', path));

  const drawText = (text: string, marks: readonly number[] = []) => {
    const marked = new Set(marks);
    const letters = Array.from(text);

    return marks.length === 0
      ? text
      : letters.map((letter, index) => (marked.has(index) ? h.mark.children(letter) : letter));
  };

  const drawRow = (command: PaletteCommand<M>) => {
    const { label, name = label, note = '', marks, icon, detail, keys, current, opens } = command;
    const marker = current === true ? h.span.class('paletteCurrent').children('Current') : null;
    const hint = keys ? keyHints(h, keys) : null;
    const arrow = opens === true ? drawIcon(icons.next) : null;

    return [
      drawIcon(icon),
      h.span.class('paletteName').children(drawText(name, marks?.name)),
      note === '' ? null : h.span.class('paletteNote').children(drawText(note, marks?.note)),
      h.span.class('paletteDetail').children(marker, detail, hint, arrow),
    ];
  };

  const search = () => {
    const matches = palette.groups.flatMap(({ name, commands }) =>
      commands.map((command) => ({ ...command, group: name, id: name + '\n' + command.label })),
    );

    const found = matches.slice(0, mostRows);
    const hidden = matches.length - found.length;
    const commands = new Map(found.map((command) => [command.id, command]));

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
          const cutOff = command?.name === undefined ? {} : tip(command.label);
          const plain = command?.message === undefined ? '' : undefined;

          return command === undefined
            ? null
            : parts
                .item({ element: h.div, value })
                .class('paletteItem')
                .attrs({ ...cutOff, 'data-plain': plain })
                .children(drawRow(command));
        };

        const groups = parts.groups.map(({ key = '', items }) =>
          parts.group({ element: h.div, group: key }).children(
            parts.groupLabel({ element: h.div, group: key }).class('paletteHeading').children(key),
            items.map(({ value }) => drawItem(value)),
          ),
        );

        const more =
          hidden === 0
            ? null
            : h.p.class('paletteMore').children(hidden + ' more. Type to find them.');

        const field = h.div.class('paletteField').children(
          drawIcon(icons.search),
          parts
            .input(h.input)
            .class('paletteInput')
            .attr('aria-label', palette.searches)
            .attr('placeholder', palette.searches + '…')
            .attr('autocomplete', 'off')
            .attr('spellcheck', 'false')
            .on('keydown', ({ key, repeat, composing }) => {
              const editing = repeat || composing || palette.query !== '';

              return key === 'Backspace' && !editing ? back : undefined;
            }),
        );

        return h.div(
          field,
          parts.empty(h.div).class('paletteEmpty').children(palette.nothing),
          parts.list(h.div).class('paletteList').children(groups),
          more,
        );
      },
    });
  };

  const footer = () => {
    const backHint = back === undefined ? [] : [{ keys: ['Backspace'], action: 'Back' }];

    const runs = palette.groups.some(({ commands }) =>
      commands.some(({ message }) => message !== undefined),
    );

    const hints = [
      { keys: ['↑', '↓'], action: 'Navigate' },
      ...(runs ? [{ keys: ['Enter'], action: 'Select' }] : []),
      ...backHint,
      { keys: ['Esc'], action: 'Close' },
    ];

    return h.footer.class('paletteFooter').children(
      hints.map(({ keys, action }) =>
        h.span.class('paletteHint').children(
          keys.map((key) => h.kbd.class('paletteKey').children(key)),
          action,
        ),
      ),
    );
  };

  const content = palette.drawn ? search() : null;
  const hints = palette.drawn ? footer() : null;

  return h.dialog
    .class('palette')
    .modal(palette.open)
    .attr('closedby', 'any')
    .attr('aria-label', palette.label)
    .on('cancel', palette.closed)
    .children(content, hints);
};
