import type { Example } from '@sqve/stomme-ui-library';
import { examplesOf } from '@sqve/stomme-ui-library/effect-ui';
import { Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { HtmlLocator } from 'effect/ui/html/testing';

import { icons } from '../icons/icons.ts';
import { optionMenu } from './optionMenu.ts';

const layouts = ['Automatic', 'Side by side', 'Unified'];
const wrap = 'Wrap long lines';

const message = UiSchema.TaggedEnum({
  Opened: {},
  Closed: {},
  Picked: { name: Schema.String },
});

const menuExample = Html.component({
  name: 'OptionMenu',
  props: Schema.Struct({}),
  model: Schema.Struct({ open: Schema.Boolean, layout: Schema.String, wraps: Schema.Boolean }),
  message,
}).make({
  init: () => ({ open: false, layout: 'Automatic', wraps: false }),
  update: {
    Opened: ({ model }) => ({ ...model, open: true }),
    Closed: ({ model }) => ({ ...model, open: false }),
    Picked: ({ model }, { name }) => {
      if (name === wrap) {
        return { ...model, wraps: !model.wraps };
      }

      return layouts.includes(name) ? { ...model, layout: name } : model;
    },
  },
  view: (h, { open, layout, wraps }) =>
    optionMenu(h, {
      label: 'View',
      description: `View, ${layout}`,
      state: layout,
      icon: icons.columns,
      open,
      groups: [
        {
          name: 'Layout',
          options: layouts.map((name) => ({
            kind: 'choice',
            name,
            picked: name === layout,
            note: name === 'Automatic' ? 'side by side' : undefined,
          })),
        },
        { name: 'Display', options: [{ kind: 'switch', name: wrap, picked: wraps }] },
        {
          name: 'Files',
          options: [
            { kind: 'action', name: 'Collapse all', disabled: false },
            { kind: 'action', name: 'Expand all', disabled: true },
          ],
        },
      ],
      opened: message.Opened(),
      closed: message.Closed(),
      left: message.Closed(),
      picked: (name) => message.Picked({ name }),
    }),
});

const example = examplesOf(menuExample);

export const examples: readonly Example[] = [
  {
    ...example(
      'standard',
      {},
      'Press the button. A choice has a check, and a switch shows when it is off too. The last action is pale.',
      HtmlLocator.role('button', { name: 'View, Automatic' }),
    ),
    opens: { click: 'button' },
  },
];
