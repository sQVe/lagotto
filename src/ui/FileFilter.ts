import { Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { Input, Menu } from 'effect/ui/kit';

import { plainButton } from '../kit/button.ts';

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
    const narrowed = picked.length > 0 ? '' : undefined;
    const label = ['Filter by kind', ...picked].join(', ');

    return h.div.class('fileFilter').children(
      h.svg
        .class('filterIcon')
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
        .attr('aria-label', 'Filter files')
        .attr('placeholder', 'Filter files')
        .attr('autocomplete', 'off')
        .attr('spellcheck', 'false'),
      Menu(h, {
        props: {
          open: model.open,
          align: 'end',
          sideOffset: 8,
          items: kinds.map((kind) => ({
            value: kind.name,
            label: kind.name,
            checked: kind.picked,
          })),
        },
        onEmit: {
          RequestedOpen: () => Messages.OpenedKinds(),
          RequestedClose: () => Messages.ClosedKinds(),
          Picked: ({ value }) => Messages.PickedKind({ kind: value }),
          Highlighted: () => undefined,
          RequestedQuery: () => undefined,
          Settled: () => undefined,
        },
        view: (menu) => {
          const trigger = menu
            .trigger({ element: plainButton(h, 'icon') })
            .class('filterKinds')
            .attr('aria-label', label)
            .attr('title', label)
            .attr('data-narrowed', narrowed)
            .children(
              h.svg
                .class('filterIcon')
                .attr('viewBox', '0 0 16 16')
                .attr('aria-hidden', 'true')
                .children(h.path.attr('d', 'M2.5 4.5H13.5M4.5 8H11.5M6.5 11.5H9.5')),
            );

          return h.div(
            trigger,
            menu
              .positioner(h.div)
              .class('menuPlace')
              .children(
                menu
                  .popup(h.div)
                  .class('menu')
                  .attr('aria-label', 'Filter by kind')
                  .children(
                    kinds.map((kind) =>
                      menu
                        .checkboxItem({ element: h.div, value: kind.name })
                        .class('menuItem')
                        .children(
                          kind.name,
                          h.span.class('menuCount').children(String(kind.count)),
                        ),
                    ),
                  ),
              ),
          );
        },
      }),
    );
  },
});
