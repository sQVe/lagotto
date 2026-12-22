import { Effect, Schema } from 'effect';
import { Command, UiSchema } from 'effect/ui';
import { Html, HtmlSubscription } from 'effect/ui/html';

import { contextMenu, OpenedMenu } from '../kit/contextMenu.ts';
import { commands, hotkey, keysOf } from './commands.ts';

type OpenedMenu = typeof OpenedMenu.Type;

const Events = UiSchema.TaggedEnum({
  ToggledFile: { index: Schema.Int },
  CopiedSelection: {},
});

export const ActionMenuMessage = UiSchema.TaggedEnum({
  OpenedMenu: { menu: OpenedMenu },
  ClosedMenu: {},
  PickedAction: { action: Schema.String },
  CopiedText: {},
  FailedCopy: {},
  PressedCopy: {},
  CompletedNotice: {},
});

export const CopyText = Command.make('CopyText', { args: { text: Schema.String } }, ({ text }) =>
  Effect.tryPromise(() => navigator.clipboard.writeText(text)).pipe(
    Effect.match({
      onSuccess: () => ActionMenuMessage.CopiedText(),
      onFailure: () => ActionMenuMessage.FailedCopy(),
    }),
  ),
);

export const WaitForNotice = Command.make('WaitForNotice', { args: {}, mode: 'switch' }, () =>
  Effect.as(Effect.sleep('4 seconds'), ActionMenuMessage.CompletedNotice()),
);

const labels = { file: 'File', selection: 'Selection', branch: 'Branch' };

const actionsFor = (menu: OpenedMenu | null, closed: readonly number[]) => {
  if (menu?.kind === 'file') {
    const fold = closed.includes(menu.index) ? 'Expand file' : 'Collapse file';

    return [
      { value: 'path', label: 'Copy path' },
      { value: 'name', label: 'Copy file name' },
      { value: 'fold', label: fold, apart: true },
    ];
  }

  if (menu?.kind === 'selection') {
    return [{ value: 'selection', label: 'Copy', keys: keysOf(commands.copy) }];
  }

  return menu ? [{ value: 'branch', label: 'Copy branch name' }] : [];
};

export const ActionMenu = Html.component({
  name: 'ActionMenu',
  props: Schema.Struct({
    paths: Schema.Array(Schema.String),
    branch: Schema.String,
    closed: Schema.Array(Schema.Int),
  }),
  model: Schema.Struct({ menu: Schema.NullOr(OpenedMenu), failed: Schema.Boolean }),
  message: ActionMenuMessage,
  events: Events,
}).make({
  init: () => ({ menu: null, failed: false }),
  update: {
    OpenedMenu: (_, { menu }) => ({ menu, failed: false }),
    ClosedMenu: ({ model }) => ({ ...model, menu: null }),
    PickedAction: (context, { action }) => {
      const index = context.model.menu?.index ?? -1;
      const path = context.props.paths[index] ?? '';

      switch (action) {
        case 'path':
          return context.run(CopyText.make({ text: path }));
        case 'name':
          return context.run(CopyText.make({ text: path.slice(path.lastIndexOf('/') + 1) }));
        case 'branch':
          return context.run(CopyText.make({ text: context.props.branch }));
        case 'fold':
          return context.emit(Events.ToggledFile({ index }));
        default:
          return context.emit(Events.CopiedSelection());
      }
    },
    CopiedText: ({ model }) => model,
    FailedCopy: (context) =>
      context.set({ ...context.model, failed: true }).run(WaitForNotice.make({})),
    CompletedNotice: ({ model }) => ({ ...model, failed: false }),
    PressedCopy: (context) =>
      context.set({ ...context.model, menu: null }).emit(Events.CopiedSelection()),
  },
  view: (h, { menu, failed }) => {
    const label = menu ? labels[menu.kind] : '';
    const actions = actionsFor(menu, h.props.closed);

    const failure = failed
      ? h.p.class('copyFailed').attr('role', 'alert').children('Could not copy')
      : null;

    return h.div(
      contextMenu(h, {
        label,
        menu,
        actions,
        opened: (opened) => ActionMenuMessage.OpenedMenu({ menu: opened }),
        closed: ActionMenuMessage.ClosedMenu(),
        picked: (action) => ActionMenuMessage.PickedAction({ action }),
      }),
      failure,
    );
  },
  subscriptions: ({ model }) => {
    const rows = hotkey(commands.copy, ActionMenuMessage.PressedCopy(), { whileModal: true });

    return model.menu ? [HtmlSubscription.shortcuts(rows, { preventDefault: true })] : [];
  },
});
