import { Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html, HtmlCommand, HtmlSubscription } from 'effect/ui/html';
import { Input } from 'effect/ui/kit';

import { icons } from '../kit/icons.ts';
import { optionMenu } from '../kit/optionMenu.ts';
import { plural } from '../kit/plural.ts';
import { commands, commandTip, hotkey } from './commands.ts';

const Events = UiSchema.TaggedEnum({
  TypedName: { name: Schema.String },
  PickedKind: { kind: Schema.String },
  PressedSearch: {},
});

const Messages = UiSchema.TaggedEnum({
  TypedName: { name: Schema.String },
  PickedKind: { kind: Schema.String },
  OpenedKinds: {},
  ClosedKinds: {},
  PressedSearch: {},
  CompletedFocus: {},
});

const NameField = Html.ref('NameField', 'input');

export const FileFilter = Html.component({
  name: 'FileFilter',
  props: Schema.Struct({
    name: Schema.String,
    /** How many files there are to search. */
    total: Schema.Int,
    kinds: Schema.Array(
      Schema.Struct({ name: Schema.String, count: Schema.Int, picked: Schema.Boolean }),
    ),
  }),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: Messages,
  events: Events,
}).make({
  init: () => ({ open: false }),
  update: {
    TypedName: (context, { name }) => context.emit(Events.TypedName({ name })),
    PickedKind: (context, { kind }) => context.emit(Events.PickedKind({ kind })),
    OpenedKinds: () => ({ open: true }),
    ClosedKinds: () => ({ open: false }),
    PressedSearch: (context) =>
      context.emit(Events.PressedSearch()).run(
        HtmlCommand.focus(NameField, () => Messages.CompletedFocus()),
        HtmlCommand.select(NameField, () => Messages.CompletedFocus()),
      ),
    CompletedFocus: (context) => context.model,
  },
  view: (h, model) => {
    const { name, kinds, total } = h.props;
    const picked = kinds.filter((kind) => kind.picked).map((kind) => kind.name);

    const shown = picked.length === 0 ? 'all kinds' : picked.join(', ');

    const field = h.div
      .class('searchField')
      .attrs(commandTip(commands.search))
      .children(
        h.svg
          .class('searchIcon')
          .attr('viewBox', '0 0 16 16')
          .attr('aria-hidden', 'true')
          .children(h.path.attr('d', icons.search)),
        Input(h, {
          props: { value: name },
          onUpdate: ({ value }) => Messages.TypedName({ name: value }),
        })
          .ref(NameField)
          .class('filterName')
          .attr('type', 'search')
          .attr('aria-label', 'Search files')
          .attr('placeholder', 'Search ' + plural(total, 'file'))
          .attr('autocomplete', 'off')
          .attr('spellcheck', 'false'),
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
