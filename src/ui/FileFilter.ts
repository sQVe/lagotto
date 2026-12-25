import { Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html, HtmlCommand } from 'effect/ui/html';
import { Input } from 'effect/ui/kit';

import { button } from '../kit/controls/button.ts';
import { drawIcon } from '../kit/icons/iconElement.ts';
import { icons } from '../kit/icons/icons.ts';
import { tip } from '../kit/overlays/Tooltip.ts';
import { filterMenu } from './filterMenu.ts';
import { HiddenBy } from './hiding.ts';

const Events = UiSchema.TaggedEnum({
  TypedQuery: { query: Schema.String },
  PickedKind: { kind: Schema.String },
  TypedOnly: { patterns: Schema.String },
  TypedHide: { patterns: Schema.String },
  PressedEnter: {},
  PressedDown: {},
  PressedEscape: {},
  PickedSettings: {},
});

const Messages = UiSchema.TaggedEnum({
  TypedQuery: { query: Schema.String },
  PressedClear: {},
  PickedKind: { kind: Schema.String },
  TypedOnly: { patterns: Schema.String },
  TypedHide: { patterns: Schema.String },
  OpenedFilter: {},
  ClosedFilter: {},
  PressedEnter: {},
  PressedDown: {},
  PressedEscape: {},
  PickedSettings: {},
  CompletedFocus: {},
});

const QueryField = Html.ref('QueryField', 'input');

const pressKey = ({ key, shift, ctrl, alt, meta, composing }: Html.KeyPayload) => {
  // Together with another key, Down moves or selects inside the field.
  const isPlain = ![shift, ctrl, alt, meta].includes(true);

  if (composing) {
    return undefined;
  }

  switch (key) {
    case 'Enter':
      return Messages.PressedEnter();
    case 'ArrowDown':
      return isPlain ? Messages.PressedDown() : undefined;
    case 'Escape':
      return Messages.PressedEscape();
    default:
      return undefined;
  }
};

export const FileFilter = Html.component({
  name: 'FileFilter',
  props: Schema.Struct({
    query: Schema.String,
    total: Schema.Int,
    kinds: Schema.Array(
      Schema.Struct({ name: Schema.String, count: Schema.Int, picked: Schema.Boolean }),
    ),
    only: Schema.String,
    hide: Schema.String,
    /** How many files the filter hides. */
    hidden: Schema.Int,
    /** How many of them the places in Settings hide. */
    hiddenBy: HiddenBy,
  }),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: Messages,
  events: Events,
}).make({
  init: () => ({ open: false }),
  update: {
    TypedQuery: (context, message) => context.emit(message),
    PressedClear: (context) =>
      context
        .emit(Events.TypedQuery({ query: '' }))
        .run(HtmlCommand.focus(QueryField, () => Messages.CompletedFocus())),
    PickedKind: (context, message) => context.emit(message),
    TypedOnly: (context, message) => context.emit(message),
    TypedHide: (context, message) => context.emit(message),
    OpenedFilter: () => ({ open: true }),
    ClosedFilter: () => ({ open: false }),
    PressedEnter: (context, message) => context.emit(message),
    PressedDown: (context, message) => context.emit(message),
    PressedEscape: (context, message) => context.emit(message),
    PickedSettings: (context) => context.set({ open: false }).emit(Events.PickedSettings()),
    CompletedFocus: (context) => context.model,
  },
  view: (h, model) => {
    const { query } = h.props;

    const clear =
      query === ''
        ? null
        : button(h, 'icon', Messages.PressedClear())
            .class('searchClear')
            .attr('aria-label', 'Clear search')
            .attrs(tip('Clear search'))
            .children(drawIcon(h, icons.clear));

    const menu = filterMenu(h, {
      ...h.props,
      open: model.open,
      opened: Messages.OpenedFilter(),
      closed: Messages.ClosedFilter(),
      pickedKind: (kind) => Messages.PickedKind({ kind }),
      typedOnly: (patterns) => Messages.TypedOnly({ patterns }),
      typedHide: (patterns) => Messages.TypedHide({ patterns }),
      pickedSettings: Messages.PickedSettings(),
    });

    return h.div.class('searchField').children(
      Input(h, {
        props: { value: query },
        onUpdate: ({ value }) => Messages.TypedQuery({ query: value }),
      })
        .ref(QueryField)
        .class('searchQuery')
        .attr('type', 'search')
        .attr('aria-label', 'Search file names')
        .attr('placeholder', 'Filter files')
        .attr('autocomplete', 'off')
        .attr('spellcheck', 'false')
        .on('keydown', pressKey, { preventDefault: true }),
      clear,
      menu,
    );
  },
});
