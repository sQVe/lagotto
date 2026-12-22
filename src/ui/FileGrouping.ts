import { Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';

import { Grouping } from '../core/choices.ts';
import { icons } from '../kit/icons.ts';
import { optionMenu } from '../kit/optionMenu.ts';

type Name = typeof Grouping.Type;

const names: readonly (readonly [Name, string])[] = [
  ['folder', 'By folder'],
  ['kind', 'By kind'],
];

const Events = UiSchema.TaggedEnum({ PickedGrouping: { grouping: Grouping } });

const Messages = UiSchema.TaggedEnum({
  PickedOption: { option: Schema.String },
  OpenedOptions: {},
  ClosedOptions: {},
});

export const FileGrouping = Html.component({
  name: 'FileGrouping',
  props: Schema.Struct({ grouping: Grouping }),
  model: Schema.Struct({ open: Schema.Boolean }),
  message: Messages,
  events: Events,
}).make({
  init: () => ({ open: false }),
  update: {
    PickedOption: (context, { option }) => {
      const picked = names.find(([, name]) => name === option);

      return picked ? context.emit(Events.PickedGrouping({ grouping: picked[0] })) : context.model;
    },
    OpenedOptions: () => ({ open: true }),
    ClosedOptions: () => ({ open: false }),
  },
  view: (h, model) => {
    const options = names.map(([value, name]) => ({ name, picked: value === h.props.grouping }));
    const current = options.find((option) => option.picked)?.name ?? '';

    return optionMenu(h, {
      label: 'Group files',
      description: 'Group files, ' + current,
      state: current,
      icon: icons.group,
      several: false,
      open: model.open,
      options,
      opened: Messages.OpenedOptions(),
      closed: Messages.ClosedOptions(),
      picked: (option) => Messages.PickedOption({ option }),
    });
  },
});
