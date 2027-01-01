import { Schema } from 'effect';
import { Command, UiSchema } from 'effect/ui';
import { Html, HtmlSubscription } from 'effect/ui/html';

import { Grouping, Layout } from '../core/choices/choices.ts';
import { Folds } from '../kit/FileTree/model.ts';
import { icons } from '../kit/icons/icons.ts';
import { PressAgain } from '../kit/keyboard/pressAgain.ts';
import { optionMenu } from '../kit/overlays/optionMenu.ts';
import { hotkeysPastMenu } from './commands.ts';
import { foldFilesNames } from './folding.ts';

export const DrawnLayout = Schema.Literals(['split', 'unified']);

export const layouts: readonly (readonly [typeof Layout.Type, string])[] = [
  ['automatic', 'Automatic'],
  ['split', 'Side by side'],
  ['connected', 'Connected'],
  ['unified', 'Unified'],
];

export const describeDrawn = (drawn: typeof DrawnLayout.Type): string =>
  drawn === 'split' ? 'now side by side' : 'now unified';

export const oneFileName = 'One file at a time';

export const wrapName = 'Wrap long lines';

export const whitespaceName = 'Hide whitespace changes';

export const renderedName = 'Show previews by default';
const groupingName = 'Group files by kind';

const Events = UiSchema.TaggedEnum({
  PickedGrouping: { grouping: Grouping },
  PickedLayout: { layout: Layout },
  PickedOneFile: { on: Schema.Boolean },
  PickedWrap: { wrap: Schema.Boolean },
  PickedWhitespace: { hide: Schema.Boolean },
  FoldedFiles: { closed: Schema.Boolean },
});

const Messages = UiSchema.TaggedEnum({
  PickedOption: { option: Schema.String },
  OpenedOptions: {},
  ClosedOptions: {},
  PressedHotkey: { key: Schema.String },
  LeftOptions: {},
  PressedAgain: {},
});

export const ViewMenu = Html.component({
  name: 'ViewMenu',
  props: Schema.Struct({
    grouping: Grouping,
    layout: Layout,
    drawn: DrawnLayout,
    oneFile: Schema.Boolean,
    wrap: Schema.Boolean,
    hideWhitespace: Schema.Boolean,
    folds: Folds,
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
    PickedOption: (context, { option }) => {
      if (option === oneFileName) {
        return context.emit(Events.PickedOneFile({ on: !context.props.oneFile }));
      }

      if (option === wrapName) {
        return context.emit(Events.PickedWrap({ wrap: !context.props.wrap }));
      }

      if (option === whitespaceName) {
        return context.emit(Events.PickedWhitespace({ hide: !context.props.hideWhitespace }));
      }

      if (option === groupingName) {
        const grouping = context.props.grouping === 'kind' ? 'folder' : 'kind';

        return context.emit(Events.PickedGrouping({ grouping }));
      }

      if (option === foldFilesNames.collapse || option === foldFilesNames.expand) {
        return context.emit(Events.FoldedFiles({ closed: option === foldFilesNames.collapse }));
      }

      const picked = layouts.find(([, name]) => name === option);

      return picked ? context.emit(Events.PickedLayout({ layout: picked[0] })) : context.model;
    },
    OpenedOptions: () => ({ open: true }),
    ClosedOptions: () => ({ open: false }),
    PressedHotkey: (_, { key }) => ({ open: false, next: key }),
    LeftOptions: (context) => {
      const { next } = context.model;

      return next === undefined
        ? context.model
        : context
            .set({ open: false })
            .run(Command.map(PressAgain.make({ key: next }), () => Messages.PressedAgain()));
    },
    PressedAgain: (context) => context.model,
  },
  view: (h, model) => {
    const { grouping, layout, drawn, oneFile, wrap, hideWhitespace, folds } = h.props;

    const now = layout === 'automatic' ? describeDrawn(drawn) : undefined;
    const name = layouts.find(([value]) => value === layout)?.[1] ?? '';
    const state = now === undefined ? name : name + ', ' + now;

    const options = layouts.map(([value, option]) => {
      const picked = value === layout;
      const note = picked ? now : undefined;

      return { kind: 'choice' as const, name: option, picked, note };
    });

    return optionMenu(h, {
      label: 'View',
      description: 'View, ' + state,
      state,
      icon: icons.columns,
      open: model.open,
      groups: [
        { name: 'Layout', options },
        {
          name: 'Display',
          options: [
            { kind: 'switch', name: oneFileName, picked: oneFile },
            { kind: 'switch', name: wrapName, picked: wrap },
            { kind: 'switch', name: whitespaceName, picked: hideWhitespace },
          ],
        },
        {
          name: 'Files',
          options: [
            {
              kind: 'switch',
              name: groupingName,
              short: 'Group by kind',
              picked: grouping === 'kind',
            },
            {
              kind: 'action',
              name: foldFilesNames.collapse,
              short: 'Collapse all',
              disabled: !folds.open,
            },
            {
              kind: 'action',
              name: foldFilesNames.expand,
              short: 'Expand all',
              disabled: !folds.closed,
            },
          ],
        },
      ],
      opened: Messages.OpenedOptions(),
      closed: Messages.ClosedOptions(),
      left: Messages.LeftOptions(),
      picked: (option) => Messages.PickedOption({ option }),
    });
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
