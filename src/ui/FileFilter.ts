import { Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Input } from 'effect/ui/kit';

import { optionMenu } from '../kit/optionMenu.ts';

const Events = UiSchema.TaggedEnum({
  TypedName: { name: Schema.String },
  PickedKind: { kind: Schema.String },
});

const Messages = UiSchema.TaggedEnum({
  TypedName: { name: Schema.String },
  PickedKind: { kind: Schema.String },
  OpenedKinds: {},
  ClosedKinds: {},
});

export const FileFilter = Html.component({
  name: 'FileFilter',
  props: Schema.Struct({
    name: Schema.String,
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
  },
  view: (h, model) => {
    const { name, kinds } = h.props;
    const picked = kinds.filter((kind) => kind.picked).map((kind) => kind.name);

    const field = h.div.class('searchField').children(
      h.svg
        .class('searchIcon')
        .attr('viewBox', '0 0 16 16')
        .attr('aria-hidden', 'true')
        .children(
          h.circle.attr('cx', '7').attr('cy', '7').attr('r', '4.2'),
          h.path.attr('d', 'M10.2 10.2L13.5 13.5'),
        ),
      Input(h, {
        props: { value: name },
        onUpdate: ({ value }) => Messages.TypedName({ name: value }),
      })
        .class('filterName')
        .attr('type', 'search')
        .attr('aria-label', 'Search files')
        .attr('placeholder', 'Search files')
        .attr('autocomplete', 'off')
        .attr('spellcheck', 'false'),
    );

    return h.div.class('fileFilter').children(
      field,
      optionMenu(h, {
        label: 'Filter by kind',
        description: ['Filter by kind', ...picked].join(', '),
        icon: 'M2.5 4.5H13.5M4.5 8H11.5M6.5 11.5H9.5',
        active: picked.length > 0,
        several: true,
        open: model.open,
        options: kinds,
        opened: Messages.OpenedKinds(),
        closed: Messages.ClosedKinds(),
        picked: (kind) => Messages.PickedKind({ kind }),
      }),
    );
  },
});
