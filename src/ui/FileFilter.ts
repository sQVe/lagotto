import { Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html, HtmlCommand, HtmlSubscription } from 'effect/ui/html';
import { Input } from 'effect/ui/kit';

import { button } from '../kit/button.ts';
import { icons } from '../kit/icons.ts';
import { optionMenu } from '../kit/optionMenu.ts';
import { plural } from '../kit/plural.ts';
import { commands, commandTip, hotkey } from './commands.ts';

export const Mode = Schema.Literals(['name', 'text']);

const Events = UiSchema.TaggedEnum({
  TypedQuery: { query: Schema.String },
  PickedMode: { mode: Mode },
  PickedKind: { kind: Schema.String },
  /** The hotkey was pressed. `again` says that the field had the focus already. */
  PressedSearch: { again: Schema.Boolean },
  PressedEnter: { back: Schema.Boolean },
  PressedDown: {},
  PressedEscape: {},
});

const Messages = UiSchema.TaggedEnum({
  TypedQuery: { query: Schema.String },
  PickedMode: { mode: Mode },
  PickedKind: { kind: Schema.String },
  OpenedKinds: {},
  ClosedKinds: {},
  EnteredField: {},
  LeftField: {},
  PressedSearch: {},
  PressedEnter: { back: Schema.Boolean },
  PressedDown: {},
  PressedEscape: {},
  CompletedFocus: {},
});

const QueryField = Html.ref('QueryField', 'input');

const modes = [
  { mode: 'name', name: 'Name', searches: 'Search file names' },
  { mode: 'text', name: 'Text', searches: 'Search text in the changes' },
] as const;

const pressKey = ({ key, shift, composing }: Html.KeyPayload) => {
  if (composing) {
    return undefined;
  }

  switch (key) {
    case 'Enter':
      return Messages.PressedEnter({ back: shift });
    case 'ArrowDown':
      return Messages.PressedDown();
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
    /** How many files there are to search. */
    total: Schema.Int,
    kinds: Schema.Array(
      Schema.Struct({ name: Schema.String, count: Schema.Int, picked: Schema.Boolean }),
    ),
  }),
  model: Schema.Struct({ open: Schema.Boolean, focused: Schema.Boolean }),
  message: Messages,
  events: Events,
}).make({
  init: () => ({ open: false, focused: false }),
  update: {
    TypedQuery: (context, message) => context.emit(message),
    PickedMode: (context, message) => context.emit(message),
    PickedKind: (context, message) => context.emit(message),
    OpenedKinds: ({ model }) => ({ ...model, open: true }),
    ClosedKinds: ({ model }) => ({ ...model, open: false }),
    EnteredField: ({ model }) => ({ ...model, focused: true }),
    LeftField: ({ model }) => ({ ...model, focused: false }),
    PressedSearch: (context) =>
      context.emit(Events.PressedSearch({ again: context.model.focused })).run(
        HtmlCommand.focus(QueryField, () => Messages.CompletedFocus()),
        HtmlCommand.select(QueryField, () => Messages.CompletedFocus()),
      ),
    PressedEnter: (context, message) => context.emit(message),
    PressedDown: (context, message) => context.emit(message),
    PressedEscape: (context, message) => context.emit(message),
    CompletedFocus: (context) => context.model,
  },
  view: (h, model) => {
    const { query, mode, kinds, total } = h.props;
    const picked = kinds.filter((kind) => kind.picked).map((kind) => kind.name);

    const shown = picked.length === 0 ? 'all kinds' : picked.join(', ');
    const searches = modes.find((other) => other.mode === mode)?.searches ?? '';
    const placeholder = mode === 'text' ? 'Search text' : 'Search ' + plural(total, 'file');

    const drawMode = (option: (typeof modes)[number]) => {
      const pressed = option.mode === mode ? 'true' : 'false';

      return button(h, 'small', Messages.PickedMode({ mode: option.mode }))
        .class('searchMode')
        .attr('aria-pressed', pressed)
        .attrs(commandTip({ ...commands.search, name: option.searches }))
        .children(option.name);
    };

    const field = h.div.class('searchField').children(
      h.svg
        .class('searchIcon')
        .attr('viewBox', '0 0 16 16')
        .attr('aria-hidden', 'true')
        .children(h.path.attr('d', icons.search)),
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
      optionMenu(h, {
        label: 'Filter by kind',
        description: ['Filter by kind', ...picked].join(', '),
        state: 'Showing ' + shown,
        icon: icons.filter,
        active: picked.length > 0,
        several: true,
        open: model.open,
        options: kinds.map((kind) => ({
          name: kind.name,
          picked: kind.picked,
          note: String(kind.count),
        })),
        opened: Messages.OpenedKinds(),
        closed: Messages.ClosedKinds(),
        picked: (kind) => Messages.PickedKind({ kind }),
      }),
    );
  },
  subscriptions: () => [
    HtmlSubscription.shortcuts(hotkey(commands.search, Messages.PressedSearch()), {
      preventDefault: true,
    }),
  ],
});
