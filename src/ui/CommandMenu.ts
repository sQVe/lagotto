import { Effect, Schema } from 'effect';
import { Command, UiSchema } from 'effect/ui';
import { Html, HtmlCommand, HtmlSubscription } from 'effect/ui/html';

import { Grouping, Layout, Markdown } from '../core/choices.ts';
import { commandPalette } from '../kit/commandPalette.ts';
import { icons } from '../kit/icons.ts';
import { commands, hotkey, keysOf } from './commands.ts';
import { sidebarAction } from './sidebarButton.ts';
import { describeDrawn, DrawnLayout, layouts, wrapName } from './ViewMenu.ts';

const hotkeys = Object.values(commands).map((command) => ({
  label: command.name,
  keys: keysOf(command),
  icon: icons.keyboard,
}));

const Submenu = Schema.Literals(['kind', 'grouping', 'layout', 'markdown', 'hotkeys']);

const Events = UiSchema.TaggedEnum({
  PickedGrouping: { grouping: Grouping },
  PickedLayout: { layout: Layout },
  PickedWrap: { wrap: Schema.Boolean },
  PickedMarkdown: { markdown: Markdown },
  PickedKind: { kind: Schema.String },
  PickedAll: {},
  PickedFile: { index: Schema.Int },
  PickedViewed: {},
  PickedSidebar: { sidebar: Schema.Boolean },
});

export const CommandMenuMessage = UiSchema.TaggedEnum({
  RequestedMenu: {},
  ClosedMenu: {},
  OpenedSubmenu: { submenu: Submenu },
  LeftSubmenu: {},
  TypedQuery: { query: Schema.String },
  PickedGrouping: { grouping: Grouping },
  PickedLayout: { layout: Layout },
  PickedWrap: { wrap: Schema.Boolean },
  PickedMarkdown: { markdown: Markdown },
  PickedKind: { kind: Schema.String },
  PickedAll: {},
  PickedFile: { index: Schema.Int },
  PickedViewed: {},
  PickedSidebar: { sidebar: Schema.Boolean },
  ReturnedFocus: { sidebar: Schema.Boolean },
  FadedOut: {},
});

/** Waits until the closing menu can no longer be seen. Its style sheet sets a shorter fade. */
export const FadeOut = Command.make('FadeOut', { args: {}, mode: 'switch' }, () =>
  Effect.sleep('200 millis').pipe(Effect.as(CommandMenuMessage.FadedOut())),
);

export const CommandMenu = Html.component({
  name: 'CommandMenu',
  props: Schema.Struct({
    grouping: Grouping,
    layout: Layout,
    drawn: DrawnLayout,
    wrap: Schema.Boolean,
    markdown: Markdown,
    /** Whether the sidebar is open. */
    sidebar: Schema.Boolean,
    kinds: Schema.Array(
      Schema.Struct({ name: Schema.String, count: Schema.Int, picked: Schema.Boolean }),
    ),
    filtering: Schema.Boolean,
    /** Whether the current file is viewed, or nothing without one. */
    viewed: Schema.UndefinedOr(Schema.Boolean),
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
  }),
  message: CommandMenuMessage,
  events: Events,
}).make({
  init: () => ({
    open: false,
    drawn: false,
    submenu: undefined,
    query: '',
  }),
  update: {
    RequestedMenu: (context) =>
      context.model.open
        ? context.set({ ...context.model, open: false }).run(FadeOut.make({}))
        : { open: true, drawn: true, submenu: undefined, query: '' },
    ClosedMenu: (context) => context.set({ ...context.model, open: false }).run(FadeOut.make({})),
    OpenedSubmenu: ({ model }, { submenu }) => ({ ...model, submenu, query: '' }),
    LeftSubmenu: ({ model }) => ({ ...model, submenu: undefined }),
    TypedQuery: ({ model }, { query }) => ({ ...model, query }),
    PickedGrouping: (context, { grouping }) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedGrouping({ grouping })),
    PickedLayout: (context, { layout }) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedLayout({ layout })),
    PickedWrap: (context, { wrap }) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedWrap({ wrap })),
    PickedMarkdown: (context, { markdown }) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedMarkdown({ markdown })),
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
    PickedViewed: (context) =>
      context
        .set({ ...context.model, open: false })
        .run(FadeOut.make({}))
        .emit(Events.PickedViewed()),
    // The closed dialog gives the focus back, which it can only do while the sidebar still shows.
    PickedSidebar: (context, { sidebar }) =>
      context.set({ ...context.model, open: false }).run(
        FadeOut.make({}),
        HtmlCommand.waitForPaint(() => CommandMenuMessage.ReturnedFocus({ sidebar })),
      ),
    ReturnedFocus: (context, { sidebar }) => context.emit(Events.PickedSidebar({ sidebar })),
    FadedOut: ({ model }) => (model.open ? model : { ...model, drawn: false }),
  },
  view: (h, model) => {
    const { grouping, layout, drawn, wrap, markdown, sidebar } = h.props;
    const { kinds, filtering, viewed, files, order } = h.props;

    const reload = 'After reload';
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
        id: 'layout' as const,
        name: 'Diff layout',
        now: layouts.find(([value]) => value === layout)?.[1] ?? '',
        icon: icons.columns,
        choices: layouts.map(([value, name]) => ({
          label: 'Diff layout: ' + name,
          short: name,
          detail: value === 'automatic' && layout === value ? describeDrawn(drawn) : undefined,
          current: value === layout,
          message: CommandMenuMessage.PickedLayout({ layout: value }),
        })),
      },
      {
        id: 'markdown' as const,
        name: 'Open Markdown as',
        now: markdown === 'rendered' ? 'Rendered' : 'Source',
        icon: icons.eye,
        choices: [
          {
            label: 'Open Markdown rendered',
            short: 'Rendered',
            detail: reload,
            current: markdown === 'rendered',
            message: CommandMenuMessage.PickedMarkdown({ markdown: 'rendered' }),
          },
          {
            label: 'Open Markdown as source',
            short: 'Source',
            detail: reload,
            current: markdown === 'source',
            message: CommandMenuMessage.PickedMarkdown({ markdown: 'source' }),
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

    const changeWrap = {
      label: wrapName,
      note: wrap ? 'On' : 'Off',
      icon: icons.wrap,
      message: CommandMenuMessage.PickedWrap({ wrap: !wrap }),
    };

    const changeSidebar = {
      label: sidebarAction(sidebar),
      icon: icons.sidebar,
      keys: keysOf(commands.sidebar),
      message: CommandMenuMessage.PickedSidebar({ sidebar: !sidebar }),
    };

    const markFile =
      viewed === undefined
        ? []
        : [
            {
              label: viewed ? 'Mark file as not viewed' : commands.viewed.name,
              icon: icons.check,
              keys: keysOf(commands.viewed),
              message: CommandMenuMessage.PickedViewed(),
            },
          ];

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
        {
          name: 'Actions',
          commands: [...showAll, ...actions, changeWrap, changeSidebar, ...markFile, showHotkeys],
        },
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
