import { Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';

import { Layout } from '../core/choices.ts';
import { icons } from '../kit/icons.ts';
import { optionMenu } from '../kit/optionMenu.ts';

/** The layouts that can be drawn. */
export const DrawnLayout = Schema.Literals(['split', 'unified']);

export const layouts: readonly (readonly [typeof Layout.Type, string])[] = [
  ['automatic', 'Automatic'],
  ['split', 'Side by side'],
  ['unified', 'Unified'],
];

export const describeDrawn = (drawn: typeof DrawnLayout.Type): string =>
  drawn === 'split' ? 'now side by side' : 'now unified';

const Events = UiSchema.TaggedEnum({ PickedLayout: { layout: Layout } });

const Messages = UiSchema.TaggedEnum({
  PickedOption: { option: Schema.String },
  OpenedOptions: {},
  ClosedOptions: {},
});

export const ViewMenu = Html.component({
  name: 'ViewMenu',
  props: Schema.Struct({ layout: Layout, drawn: DrawnLayout }),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: Messages,
  events: Events,
}).make({
  init: () => ({ open: false }),
  update: {
    PickedOption: (context, { option }) => {
      const picked = layouts.find(([, name]) => name === option);

      return picked ? context.emit(Events.PickedLayout({ layout: picked[0] })) : context.model;
    },
    OpenedOptions: () => ({ open: true }),
    ClosedOptions: () => ({ open: false }),
  },
  view: (h, model) => {
    const { layout, drawn } = h.props;

    const now = layout === 'automatic' ? describeDrawn(drawn) : undefined;
    const name = layouts.find(([value]) => value === layout)?.[1] ?? '';
    const state = now === undefined ? name : name + ', ' + now;

    const options = layouts.map(([value, option]) => {
      const picked = value === layout;
      const note = picked ? now : undefined;

      return { name: option, picked, note };
    });

    return optionMenu(h, {
      label: 'View',
      heading: 'Layout',
      description: 'View, ' + state,
      state,
      icon: icons.columns,
      several: false,
      open: model.open,
      options,
      opened: Messages.OpenedOptions(),
      closed: Messages.ClosedOptions(),
      picked: (option) => Messages.PickedOption({ option }),
    });
  },
});
