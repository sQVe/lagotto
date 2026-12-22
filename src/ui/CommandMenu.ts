import { Effect, Schema } from 'effect';
import { Command, Component, UiSchema } from 'effect/ui';
import { Html, HtmlSubscription } from 'effect/ui/html';

import { commandPalette } from '../kit/commandPalette.ts';
import { icons } from '../kit/icons.ts';
import { preferred, saveDefault } from '../kit/markdownPreference.ts';
import { commands, hotkey, keysOf } from './commands.ts';
import { Grouping } from './FileGrouping.ts';

const hotkeys = Object.values(commands).map((command) => ({
  label: command.name,
  keys: keysOf(command),
  icon: icons.keyboard,
}));

const Submenu = Schema.Literals(['kind', 'grouping', 'markdown', 'hotkeys']);

const Events = UiSchema.TaggedEnum({
  PickedGrouping: { grouping: Grouping },
  PickedKind: { kind: Schema.String },
  PickedAll: {},
  PickedFile: { index: Schema.Int },
});

export const CommandMenuMessage = UiSchema.TaggedEnum({
  RequestedMenu: {},
  ClosedMenu: {},
  OpenedSubmenu: { submenu: Submenu },
  LeftSubmenu: {},
  TypedQuery: { query: Schema.String },
  PickedGrouping: { grouping: Grouping },
  PickedKind: { kind: Schema.String },
  PickedAll: {},
  PickedFile: { index: Schema.Int },
  ChoseDefault: { rendered: Schema.Boolean },
  LoadedDefault: { rendered: Schema.Boolean },
  SavedDefault: { rendered: Schema.Boolean },
  FailedSave: {},
  FadedOut: {},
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

/** Waits until the closing menu can no longer be seen. Its style sheet sets a shorter fade. */
const FadeOut = Command.make('FadeOut', { args: {}, mode: 'switch' }, () =>
  Effect.sleep('200 millis').pipe(Effect.as(CommandMenuMessage.FadedOut())),
);

export const CommandMenuNoDeps = Html.component({
  name: 'CommandMenu',
  props: Schema.Struct({
    grouping: Grouping,
    kinds: Schema.Array(
      Schema.Struct({ name: Schema.String, count: Schema.Int, picked: Schema.Boolean }),
    ),
    filtering: Schema.Boolean,
    files: Schema.Array(
      Schema.Struct({ path: Schema.String, from: Schema.optionalKey(Schema.String) }),
    ),
    order: Schema.Array(Schema.Int),
  }),
  model: Schema.Struct({
    open: Schema.Boolean,
    /** Stays true while the closed menu fades out. */
    drawn: Schema.Boolean,
    submenu: Schema.UndefinedOr(Submenu),
    query: Schema.String,
    rendered: Schema.Boolean,
    error: Schema.Boolean,
  }),
  message: CommandMenuMessage,
  events: Events,
}).make({
  init: () => ({
    open: false,
    drawn: false,
    submenu: undefined,
    query: '',
    rendered: true,
    error: false,
  }),
  update: {
    RequestedMenu: (context) =>
      context.model.open
        ? context.set({ ...context.model, open: false }).run(FadeOut.make({}))
        : context.run(MarkdownPreference.make({})),
    ClosedMenu: (context) => context.set({ ...context.model, open: false }).run(FadeOut.make({})),
    OpenedSubmenu: ({ model }, { submenu }) => ({ ...model, submenu, query: '', error: false }),
    LeftSubmenu: ({ model }) => ({ ...model, submenu: undefined, error: false }),
    TypedQuery: ({ model }, { query }) => ({ ...model, query }),
    PickedGrouping: (context, { grouping }) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedGrouping({ grouping })),
    PickedKind: (context, { kind }) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedKind({ kind })),
    PickedAll: (context) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedAll()),
    PickedFile: (context, { index }) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedFile({ index })),
    ChoseDefault: (context, { rendered }) => context.run(MarkdownPreference.make({ rendered })),
    LoadedDefault: (_, { rendered }) => ({
      open: true,
      drawn: true,
      submenu: undefined,
      query: '',
      rendered,
      error: false,
    }),
    SavedDefault: (context, { rendered }) =>
      context.set({ ...context.model, open: false, rendered, error: false }).run(FadeOut.make({})),
    FailedSave: ({ model }) => ({ ...model, error: true }),
    FadedOut: ({ model }) => (model.open ? model : { ...model, drawn: false }),
  },
  view: (h, model) => {
    const { grouping, kinds, filtering, files, order } = h.props;
    const reload = 'After reload';
    const error = model.error ? 'Could not save your preference.' : undefined;
    const picked = kinds.filter((kind) => kind.picked).map((kind) => kind.name);

    const submenus = [
      {
        id: 'kind' as const,
        name: 'Filter by kind',
        now: picked.join(', '),
        icon: icons.filter,
        choices: kinds.map((kind) => ({
          label: (kind.picked ? 'Stop filtering' : 'Filter') + ' by kind: ' + kind.name,
          short: kind.name,
          detail: String(kind.count),
          current: kind.picked,
          message: CommandMenuMessage.PickedKind({ kind: kind.name }),
        })),
      },
      {
        id: 'grouping' as const,
        name: 'Group files by',
        now: grouping === 'folder' ? 'Folder' : 'Kind',
        icon: icons.group,
        choices: [
          {
            label: 'Group files by folder',
            short: 'Folder',
            detail: undefined,
            current: grouping === 'folder',
            message: CommandMenuMessage.PickedGrouping({ grouping: 'folder' }),
          },
          {
            label: 'Group files by kind',
            short: 'Kind',
            detail: undefined,
            current: grouping === 'kind',
            message: CommandMenuMessage.PickedGrouping({ grouping: 'kind' }),
          },
        ],
      },
      {
        id: 'markdown' as const,
        name: 'Open Markdown as',
        now: model.rendered ? 'Rendered' : 'Source',
        icon: icons.eye,
        choices: [
          {
            label: 'Open Markdown rendered',
            short: 'Rendered',
            detail: reload,
            current: model.rendered,
            message: CommandMenuMessage.ChoseDefault({ rendered: true }),
          },
          {
            label: 'Open Markdown as source',
            short: 'Source',
            detail: reload,
            current: !model.rendered,
            message: CommandMenuMessage.ChoseDefault({ rendered: false }),
          },
        ],
      },
    ].filter(({ choices }) => choices.length > 0);

    const openFile = (index: number) => {
      const { path = '', from = '' } = files[index] ?? {};
      const start = path.lastIndexOf('/') + 1;

      return {
        label: path,
        name: path.slice(start),
        note: path.slice(0, Math.max(0, start - 1)),
        keywords: from,
        icon: icons.file,
        message: CommandMenuMessage.PickedFile({ index }),
      };
    };

    const showHotkeys = {
      label: 'Hotkeys…',
      icon: icons.keyboard,
      opens: true,
      message: CommandMenuMessage.OpenedSubmenu({ submenu: 'hotkeys' }),
    };

    const listGroups = () => {
      if (model.submenu === 'hotkeys') {
        return [{ name: 'Hotkeys', commands: hotkeys }];
      }

      const inside = submenus.find(({ id }) => id === model.submenu);

      if (inside) {
        const { name, icon, choices } = inside;

        const listed = choices.map(({ short, detail, current, message }) => ({
          label: short,
          detail,
          current,
          icon,
          message,
        }));

        return [{ name, commands: listed }];
      }

      const showAll = filtering
        ? [
            {
              label: 'Show all files',
              icon: icons.filter,
              message: CommandMenuMessage.PickedAll(),
            },
          ]
        : [];

      // Typing reaches every choice at once, so nobody has to know which list holds it.
      const actions =
        model.query.trim() === ''
          ? submenus.map(({ id, name, now, icon }) => ({
              label: name + '…',
              note: now,
              icon,
              opens: true,
              message: CommandMenuMessage.OpenedSubmenu({ submenu: id }),
            }))
          : submenus.flatMap(({ icon, choices }) => choices.map((choice) => ({ ...choice, icon })));

      return [
        { name: 'Actions', commands: [...showAll, ...actions, showHotkeys] },
        { name: 'Files', commands: order.map(openFile) },
      ];
    };

    const back = model.submenu === undefined ? undefined : CommandMenuMessage.LeftSubmenu();

    const groups = model.drawn ? listGroups() : [];

    const choiceTexts = { searches: 'Search choices', nothing: 'No matching choices.' };

    const texts = back
      ? choiceTexts
      : { searches: 'Search commands and files', nothing: 'No matching commands or files.' };

    const hotkeyTexts = { searches: 'Search hotkeys', nothing: 'No matching hotkeys.' };

    return commandPalette(h, {
      label: 'Commands and files',
      ...texts,
      ...(model.submenu === 'hotkeys' ? hotkeyTexts : {}),
      open: model.open,
      drawn: model.drawn,
      query: model.query,
      error,
      typed: (query) => CommandMenuMessage.TypedQuery({ query }),
      closed: CommandMenuMessage.ClosedMenu(),
      back,
      groups,
    });
  },
  subscriptions: ({ model }) => {
    // Works in a dialog only to close its own.
    const rows = hotkey(commands.menu, CommandMenuMessage.RequestedMenu(), {
      whileModal: model.open,
    });

    return [HtmlSubscription.shortcuts(rows, { preventDefault: true })];
  },
});

export const CommandMenu = CommandMenuNoDeps.pipe(Component.provide(MarkdownPreference.layer));
