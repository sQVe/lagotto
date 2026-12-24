import { Effect, Schema } from 'effect';
import { Command, UiSchema } from 'effect/ui';
import { Html, HtmlCommand, HtmlSubscription } from 'effect/ui/html';
import { Input } from 'effect/ui/kit';

import { button } from '../kit/controls/button.ts';
import { drawIcon } from '../kit/icons/iconElement.ts';
import { icons } from '../kit/icons/icons.ts';
import { tip } from '../kit/overlays/Tooltip.ts';
import { plural } from '../kit/plural.ts';
import { commands, commandTip, hotkey } from './commands.ts';
import { selectedLine } from './DiffView/selection/selection.ts';
import { filterMenu } from './filterMenu.ts';
import { HiddenBy } from './hiding.ts';

export const Mode = Schema.Literals(['name', 'text']);

const Events = UiSchema.TaggedEnum({
  TypedQuery: { query: Schema.String },
  PickedMode: { mode: Mode },
  PickedKind: { kind: Schema.String },
  PickedHideViewed: { on: Schema.Boolean },
  TypedOnly: { patterns: Schema.String },
  TypedHide: { patterns: Schema.String },
  /**
   * The hotkey was pressed. `again` says that the field had the focus already, and `selected` what is
   * selected in the diff.
   */
  PressedSearch: { again: Schema.Boolean, selected: Schema.optionalKey(Schema.String) },
  PressedEnter: { back: Schema.Boolean },
  PressedDown: {},
  PressedEscape: {},
  PickedSettings: {},
});

const Messages = UiSchema.TaggedEnum({
  TypedQuery: { query: Schema.String },
  PressedClear: {},
  PressedMode: {},
  PickedMode: { mode: Mode },
  PickedKind: { kind: Schema.String },
  PickedHideViewed: { on: Schema.Boolean },
  TypedOnly: { patterns: Schema.String },
  TypedHide: { patterns: Schema.String },
  OpenedFilter: {},
  ClosedFilter: {},
  EnteredField: {},
  LeftField: {},
  PressedSearch: {},
  TookSelection: { text: Schema.String },
  PressedEnter: { back: Schema.Boolean },
  PressedDown: {},
  PressedEscape: {},
  PickedSettings: {},
  CompletedFocus: {},
});

export const TakeSelection = Command.make('TakeSelection', { args: {} }, () =>
  Effect.sync(() => Messages.TookSelection({ text: selectedLine() })),
);

const QueryField = Html.ref('QueryField', 'input');

const selectField = () => HtmlCommand.select(QueryField, () => Messages.CompletedFocus());

const modes = [
  { mode: 'name', name: 'Files', searches: 'Search file names' },
  { mode: 'text', name: 'Text', searches: 'Search text in the changes' },
] as const;

const pressKey = ({ key, shift, ctrl, alt, meta, composing }: Html.KeyPayload) => {
  // Together with another key, Down moves or selects inside the field.
  const isPlain = ![shift, ctrl, alt, meta].includes(true);

  if (composing) {
    return undefined;
  }

  switch (key) {
    case 'Enter':
      return Messages.PressedEnter({ back: shift });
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
    mode: Mode,
    total: Schema.Int,
    kinds: Schema.Array(
      Schema.Struct({ name: Schema.String, count: Schema.Int, picked: Schema.Boolean }),
    ),
    hideViewed: Schema.Boolean,
    /** How many files are viewed. */
    viewed: Schema.Int,
    only: Schema.String,
    hide: Schema.String,
    /** How many files the filter hides. */
    hidden: Schema.Int,
    /** How many of them the places in Settings hide. */
    hiddenBy: HiddenBy,
  }),
  model: Schema.Struct({ open: Schema.Boolean, focused: Schema.Boolean }),
  message: Messages,
  events: Events,
}).make({
  init: () => ({ open: false, focused: false }),
  update: {
    TypedQuery: (context, message) => context.emit(message),
    PressedClear: (context) =>
      context
        .emit(Events.TypedQuery({ query: '' }))
        .run(HtmlCommand.focus(QueryField, () => Messages.CompletedFocus())),
    PressedMode: (context) =>
      context.run(HtmlCommand.focus(QueryField, () => Messages.CompletedFocus())),
    PickedMode: (context, message) => context.emit(message),
    PickedKind: (context, message) => context.emit(message),
    PickedHideViewed: (context, message) => context.emit(message),
    TypedOnly: (context, message) => context.emit(message),
    TypedHide: (context, message) => context.emit(message),
    OpenedFilter: ({ model }) => ({ ...model, open: true }),
    ClosedFilter: ({ model }) => ({ ...model, open: false }),
    EnteredField: ({ model }) => ({ ...model, focused: true }),
    LeftField: ({ model }) => ({ ...model, focused: false }),
    PressedSearch: (context) =>
      context.model.focused
        ? context.emit(Events.PressedSearch({ again: true })).run(selectField())
        : context.run(TakeSelection.make({})),
    TookSelection: (context, { text }) =>
      context.emit(Events.PressedSearch({ again: false, selected: text })).run(
        HtmlCommand.focus(QueryField, () => Messages.CompletedFocus()),
        selectField(),
      ),
    PressedEnter: (context, message) => context.emit(message),
    PressedDown: (context, message) => context.emit(message),
    PressedEscape: (context, message) => context.emit(message),
    PickedSettings: (context) =>
      context.set({ ...context.model, open: false }).emit(Events.PickedSettings()),
    CompletedFocus: (context) => context.model,
  },
  view: (h, model) => {
    const { query, mode, total } = h.props;
    const searches = modes.find((other) => other.mode === mode)?.searches ?? '';
    const placeholder = mode === 'text' ? 'Search text' : 'Search ' + plural(total, 'file');

    const drawMode = (option: (typeof modes)[number]) => {
      const pressed = option.mode === mode ? 'true' : 'false';

      return (
        button(h, 'small', Messages.PickedMode({ mode: option.mode }))
          .class('searchMode')
          // A button that takes the focus would leave what is typed next to the hotkeys.
          .on('mousedown', Messages.PressedMode(), { preventDefault: true })
          .attr('aria-pressed', pressed)
          .attrs(commandTip({ ...commands.search, name: option.searches }))
          .children(option.name)
      );
    };

    const clear =
      query === ''
        ? null
        : button(h, 'icon', Messages.PressedClear())
            .class('searchClear')
            .attr('aria-label', 'Clear search')
            .attrs(tip('Clear search'))
            .children(drawIcon(h, icons.clear));

    const field = h.div.class('searchField').children(
      drawIcon(h, icons.search).class('searchIcon'),
      Input(h, {
        props: { value: query },
        onUpdate: ({ value }) => Messages.TypedQuery({ query: value }),
      })
        .ref(QueryField)
        .class('searchQuery')
        .attr('type', 'search')
        .attr('aria-label', searches)
        .attr('placeholder', placeholder)
        .attr('autocomplete', 'off')
        .attr('spellcheck', 'false')
        .on('focus', Messages.EnteredField())
        .on('blur', Messages.LeftField())
        .on('keydown', pressKey, { preventDefault: true }),
      clear,
      h.div
        .class('searchModes')
        .attr('role', 'group')
        .attr('aria-label', 'What to search')
        .children(modes.map(drawMode)),
      // The field keeps the focus when the hotkey switches, so nothing else says what it searches.
      h.span.class('searchSaid').attr('aria-live', 'polite').children(searches),
    );

    return h.div.class('fileFilter').children(
      field,
      filterMenu(h, {
        ...h.props,
        open: model.open,
        opened: Messages.OpenedFilter(),
        closed: Messages.ClosedFilter(),
        pickedKind: (kind) => Messages.PickedKind({ kind }),
        pickedHideViewed: (on) => Messages.PickedHideViewed({ on }),
        typedOnly: (patterns) => Messages.TypedOnly({ patterns }),
        typedHide: (patterns) => Messages.TypedHide({ patterns }),
        pickedSettings: Messages.PickedSettings(),
      }),
    );
  },
  subscriptions: () => [
    HtmlSubscription.shortcuts(hotkey(commands.search, Messages.PressedSearch()), {
      preventDefault: true,
    }),
  ],
});
