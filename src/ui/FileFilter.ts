import { Schema } from 'effect';
import { Command, UiSchema } from 'effect/ui';
import { Html, HtmlCommand, HtmlSubscription } from 'effect/ui/html';
import { Input } from 'effect/ui/kit';

import { button } from '../kit/controls/button.ts';
import { drawIcon } from '../kit/icons/iconElement.ts';
import { icons } from '../kit/icons/icons.ts';
import { keyHints } from '../kit/keyboard/keyHints.ts';
import { PressAgain } from '../kit/keyboard/pressAgain.ts';
import { tip } from '../kit/overlays/Tooltip.ts';
import { commands, hotkeysPastMenu, keysOf } from './commands.ts';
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
  PressedHotkey: { key: Schema.String },
  LeftFilter: {},
  PressedAgain: {},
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
  model: Schema.Struct({
    open: Schema.Boolean,
    /** The hotkey to press again once the menu is gone. */
    next: Schema.optionalKey(Schema.String),
  }),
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
    PressedHotkey: (_, { key }) => ({ open: false, next: key }),
    LeftFilter: (context) => {
      const { next } = context.model;

      return next === undefined
        ? context.model
        : context
            .set({ open: false })
            .run(Command.map(PressAgain.make({ key: next }), () => Messages.PressedAgain()));
    },
    PressedAgain: (context) => context.model,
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
        : button(h, 'clear', Messages.PressedClear())
            .class('searchClear')
            .attr('aria-label', 'Clear search')
            .attrs(tip('Clear search'))
            .children(drawIcon(h, icons.clear));

    const hint =
      query === ''
        ? keyHints(h, keysOf(commands.filterFiles)).class('searchHint').attr('aria-hidden', 'true')
        : null;

    const menu = filterMenu(h, {
      ...h.props,
      open: model.open,
      opened: Messages.OpenedFilter(),
      closed: Messages.ClosedFilter(),
      left: Messages.LeftFilter(),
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
      hint,
      clear,
      menu,
    );
  },
  subscriptions: ({ model }) =>
    model.open
      ? [
          HtmlSubscription.shortcuts(
            hotkeysPastMenu((key) => Messages.PressedHotkey({ key })),
            { preventDefault: true },
          ),
        ]
      : [],
});
