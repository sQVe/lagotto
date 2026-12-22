import { Effect, Schema } from 'effect';
import { Command, Component, UiSchema } from 'effect/ui';
import { Html, HtmlSubscription } from 'effect/ui/html';

import { commandPalette } from '../kit/commandPalette.ts';
import { preferred, saveDefault } from '../kit/markdownPreference.ts';
import { Grouping } from './FileGrouping.ts';

const Events = UiSchema.TaggedEnum({
  PickedGrouping: { grouping: Grouping },
  PickedKind: { kind: Schema.String },
  PickedAll: {},
});

export const CommandMenuMessage = UiSchema.TaggedEnum({
  RequestedMenu: {},
  ClosedMenu: {},
  TypedQuery: { query: Schema.String },
  PickedGrouping: { grouping: Grouping },
  PickedKind: { kind: Schema.String },
  PickedAll: {},
  ChoseDefault: { rendered: Schema.Boolean },
  LoadedDefault: { rendered: Schema.Boolean },
  SavedDefault: { rendered: Schema.Boolean },
  FailedSave: {},
});

export class MarkdownPreference extends Command.Service<MarkdownPreference>()(
  'lagotto/ui/MarkdownPreference',
  {
    args: { rendered: Schema.optionalKey(Schema.Boolean) },
    success: CommandMenuMessage,
  },
) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ rendered }) =>
      Effect.sync(() => {
        if (rendered === undefined) {
          return CommandMenuMessage.LoadedDefault({ rendered: preferred() });
        }

        if (saveDefault(rendered)) {
          return CommandMenuMessage.SavedDefault({ rendered });
        }

        return CommandMenuMessage.FailedSave();
      }),
    ),
  );
}

export const CommandMenuNoDeps = Html.component({
  name: 'CommandMenu',
  props: Schema.Struct({
    grouping: Grouping,
    kinds: Schema.Array(
      Schema.Struct({ name: Schema.String, count: Schema.Int, picked: Schema.Boolean }),
    ),
    filtering: Schema.Boolean,
  }),
  model: Schema.Struct({
    open: Schema.Boolean,
    query: Schema.String,
    rendered: Schema.Boolean,
    error: Schema.Boolean,
  }),
  message: CommandMenuMessage,
  events: Events,
}).make({
  init: () => ({ open: false, query: '', rendered: true, error: false }),
  update: {
    RequestedMenu: (context) =>
      context.model.open
        ? { ...context.model, open: false }
        : context.run(MarkdownPreference.make({})),
    ClosedMenu: ({ model }) => ({ ...model, open: false }),
    TypedQuery: ({ model }, { query }) => ({ ...model, query }),
    PickedGrouping: (context, { grouping }) =>
      context.set({ ...context.model, open: false }).emit(Events.PickedGrouping({ grouping })),
    PickedKind: (context, { kind }) =>
      context.set({ ...context.model, open: false }).emit(Events.PickedKind({ kind })),
    PickedAll: (context) => context.set({ ...context.model, open: false }).emit(Events.PickedAll()),
    ChoseDefault: (context, { rendered }) => context.run(MarkdownPreference.make({ rendered })),
    LoadedDefault: (_, { rendered }) => ({ open: true, query: '', rendered, error: false }),
    SavedDefault: ({ model }, { rendered }) => ({ ...model, open: false, rendered, error: false }),
    FailedSave: ({ model }) => ({ ...model, error: true }),
  },
  view: (h, model) => {
    const { grouping, kinds, filtering } = h.props;
    const reload = 'After reload';
    const error = model.error ? 'Could not save your preference.' : undefined;

    const showAll = filtering
      ? [{ label: 'Show all files', message: CommandMenuMessage.PickedAll() }]
      : [];

    return commandPalette(h, {
      label: 'Commands',
      open: model.open,
      query: model.query,
      error,
      typed: (query) => CommandMenuMessage.TypedQuery({ query }),
      closed: CommandMenuMessage.ClosedMenu(),
      commands: [
        ...showAll,
        ...kinds.map(({ name, count, picked }) => ({
          label: 'Filter by kind: ' + name,
          detail: String(count),
          current: picked,
          message: CommandMenuMessage.PickedKind({ kind: name }),
        })),
        {
          label: 'Group files by folder',
          current: grouping === 'folder',
          message: CommandMenuMessage.PickedGrouping({ grouping: 'folder' }),
        },
        {
          label: 'Group files by kind',
          current: grouping === 'kind',
          message: CommandMenuMessage.PickedGrouping({ grouping: 'kind' }),
        },
        {
          label: 'Open Markdown rendered',
          detail: reload,
          current: model.rendered,
          message: CommandMenuMessage.ChoseDefault({ rendered: true }),
        },
        {
          label: 'Open Markdown as source',
          detail: reload,
          current: !model.rendered,
          message: CommandMenuMessage.ChoseDefault({ rendered: false }),
        },
      ],
    });
  },
  subscriptions: () => [
    HtmlSubscription.shortcuts([
      {
        key: 'k',
        mod: true,
        whileTyping: true,
        whileModal: true,
        message: CommandMenuMessage.RequestedMenu(),
      },
    ]),
  ],
});

export const CommandMenu = CommandMenuNoDeps.pipe(Component.provide(MarkdownPreference.layer));
