import type { Html } from 'effect/ui/html';
import { Combobox } from 'effect/ui/kit';

interface PaletteCommand<M> {
  /** Names the command and is what typing searches, so keep it unique. */
  readonly label: string;
  readonly detail?: string;
  /** Marks an option that is in effect now. */
  readonly current?: boolean;
  readonly message: M;
}

interface Palette<M> {
  readonly label: string;
  readonly open: boolean;
  readonly query: string;
  readonly error: string | undefined;
  readonly commands: readonly PaletteCommand<M>[];
  readonly typed: (query: string) => M;
  readonly closed: M;
}

/** A dialog that searches and runs commands. */
export const commandPalette = <M>(
  h: Html.H<M>,
  palette: Palette<M>,
): Html.Element<M, never, Html.EventsOf<'dialog'>, HTMLDialogElement, 'dialog'> => {
  const commands = new Map(palette.commands.map((command) => [command.label, command]));

  const search = () =>
    Combobox(h, {
      props: {
        // An inline list always shows. While open, it would keep Escape from closing the dialog.
        open: false,
        inline: true,
        autoHighlight: true,
        value: null,
        inputValue: palette.query,
        items: palette.commands.map(({ label }) => ({ value: label, label })),
      },
      onEmit: {
        Picked: ({ value }) =>
          typeof value === 'string' ? commands.get(value)?.message : undefined,
        // A pick also asks to put its label in the field.
        RequestedInputValue: ({ inputValue, reason }) =>
          reason === 'item-press' ? undefined : palette.typed(inputValue),
        RequestedOpen: () => undefined,
        RequestedClose: () => undefined,
        Highlighted: () => undefined,
        Settled: () => undefined,
      },
      view: (parts) => {
        const items = parts.items.map(({ value, label }) => {
          const command = commands.get(value);
          const current = command?.current === true ? '' : undefined;

          const detail =
            command?.detail === undefined
              ? null
              : h.span.class('paletteDetail').children(command.detail);

          const marker =
            current === undefined ? null : h.span.class('paletteCurrent').children('Current');

          return parts
            .item({ element: h.div, value })
            .class('paletteItem')
            .attr('data-current', current)
            .children(h.span.class('paletteName').children(label), marker, detail);
        });

        return h.div(
          parts
            .input(h.input)
            .class('paletteInput')
            .attr('aria-label', 'Search commands')
            .attr('placeholder', 'Search commands')
            .attr('autocomplete', 'off')
            .attr('spellcheck', 'false'),
          parts.empty(h.div).class('paletteEmpty').children('No commands match.'),
          parts.list(h.div).class('paletteList').children(items),
        );
      },
    });

  const error =
    palette.error === undefined
      ? null
      : h.p.class('paletteError').attr('role', 'alert').children(palette.error);

  const content = palette.open ? search() : null;

  return h.dialog
    .class('palette')
    .modal(palette.open)
    .attr('closedby', 'any')
    .attr('aria-label', palette.label)
    .on('cancel', palette.closed)
    .children(content, error);
};
