import { Effect, Schema } from 'effect';
import { Command, UiSchema } from 'effect/ui';
import { Html, HtmlSubscription } from 'effect/ui/html';

import { contextMenu, OpenedMenu } from '../kit/contextMenu.ts';
import { Shown } from '../kit/DiffView.ts';
import { Folds } from '../kit/FileTree.ts';
import { wholeActions } from '../kit/gaps.ts';
import { latestCopy } from '../kit/latestCopy.ts';
import { commands, hotkey, keysOf } from './commands.ts';
import { foldFilesNames } from './folding.ts';

type OpenedMenu = typeof OpenedMenu.Type;

interface Marked {
  readonly closed: readonly number[];
  readonly viewed: readonly number[];
  readonly shown: readonly (typeof Shown.Type)[];
  readonly folds: typeof Folds.Type;
}

const Events = UiSchema.TaggedEnum({
  OpenedMenu: {},
  ToggledFile: { index: Schema.Int },
  TurnedWhole: { index: Schema.Int },
  ToggledViewed: { index: Schema.Int },
  FoldedFiles: { closed: Schema.Boolean },
  CopiedSelection: {},
  MarkedSelection: {},
  StartedCopy: {},
  FailedCopy: {},
});

export const ActionMenuMessage = UiSchema.TaggedEnum({
  OpenedMenu: { menu: OpenedMenu },
  ClosedMenu: {},
  PickedAction: { action: Schema.String },
  CopiedText: {},
  FailedCopy: {},
  PressedCopy: {},
});

export const CopyText = Command.make('CopyText', { args: { text: Schema.String } }, ({ text }) =>
  Effect.tryPromise(() => latestCopy(navigator.clipboard.writeText(text))).pipe(
    Effect.match({
      onSuccess: () => ActionMenuMessage.CopiedText(),
      onFailure: () => ActionMenuMessage.FailedCopy(),
    }),
  ),
);

/** What a selection says about itself: 0 without changed lines, 1 with some, 2 if all are viewed. */
const viewedLines = 2;

const labels = { file: 'File', selection: 'Selection', branch: 'Branch' };

const actionsFor = (menu: OpenedMenu | null, { closed, viewed, shown, folds }: Marked) => {
  if (menu?.kind === 'file') {
    const fold = closed.includes(menu.index) ? 'Expand file' : 'Collapse file';
    const now = shown[menu.index];
    const mark = viewed.includes(menu.index) ? 'Mark as not viewed' : 'Mark as viewed';

    return [
      { value: 'path', label: 'Copy path' },
      { value: 'name', label: 'Copy file name' },
      { value: 'viewed', label: mark, apart: true },
      { value: 'fold', label: fold },
      ...(now ? [{ value: 'whole', label: wholeActions[now] }] : []),
      { value: 'collapseAll', label: foldFilesNames.collapse, disabled: !folds.open },
      { value: 'expandAll', label: foldFilesNames.expand, disabled: !folds.closed },
    ];
  }

  if (menu?.kind === 'selection') {
    const copy = { value: 'selection', label: 'Copy', keys: keysOf(commands.copy) };
    const label = menu.index === viewedLines ? 'Mark lines as not viewed' : 'Mark lines as viewed';
    const mark = { value: 'lines', label, keys: keysOf(commands.viewedLines), apart: true };

    return menu.index === 0 ? [copy] : [copy, mark];
  }

  return menu ? [{ value: 'branch', label: 'Copy branch name' }] : [];
};

const copyable = ({ path, branch }: { path: string; branch: string }) =>
  new Map([
    ['path', path],
    ['name', path.slice(path.lastIndexOf('/') + 1)],
    ['branch', branch],
  ]);

export const ActionMenu = Html.component({
  name: 'ActionMenu',
  props: Schema.Struct({
    paths: Schema.Array(Schema.String),
    branch: Schema.String,
    closed: Schema.Array(Schema.Int),
    viewed: Schema.Array(Schema.Int),
    shown: Schema.Array(Shown),
    folds: Folds,
  }),
  model: Schema.Struct({ menu: Schema.NullOr(OpenedMenu) }),
  message: ActionMenuMessage,
  events: Events,
}).make({
  init: () => ({ menu: null }),
  update: {
    OpenedMenu: (context, { menu }) => context.set({ menu }).emit(Events.OpenedMenu()),
    ClosedMenu: () => ({ menu: null }),
    PickedAction: (context, { action }) => {
      const index = context.model.menu?.index ?? -1;
      const path = context.props.paths[index] ?? '';
      const copied = copyable({ path, branch: context.props.branch }).get(action);

      if (copied !== undefined) {
        return context.run(CopyText.make({ text: copied })).emit(Events.StartedCopy());
      }

      switch (action) {
        case 'fold':
          return context.emit(Events.ToggledFile({ index }));
        case 'whole':
          return context.emit(Events.TurnedWhole({ index }));
        case 'collapseAll':
        case 'expandAll':
          return context.emit(Events.FoldedFiles({ closed: action === 'collapseAll' }));
        case 'viewed':
          return context.emit(Events.ToggledViewed({ index }));
        case 'lines':
          return context.emit(Events.MarkedSelection());
        default:
          return context.emit(Events.CopiedSelection());
      }
    },
    CopiedText: ({ model }) => model,
    FailedCopy: (context) => context.emit(Events.FailedCopy()),
    PressedCopy: (context) => context.set({ menu: null }).emit(Events.CopiedSelection()),
  },
  view: (h, { menu }) => {
    const label = menu ? labels[menu.kind] : '';
    const actions = actionsFor(menu, h.props);

    return contextMenu(h, {
      label,
      menu,
      actions,
      opened: (opened) => ActionMenuMessage.OpenedMenu({ menu: opened }),
      closed: ActionMenuMessage.ClosedMenu(),
      picked: (action) => ActionMenuMessage.PickedAction({ action }),
    });
  },
  subscriptions: ({ model }) => {
    const rows = hotkey(commands.copy, ActionMenuMessage.PressedCopy(), { whileModal: true });

    return model.menu ? [HtmlSubscription.shortcuts(rows, { preventDefault: true })] : [];
  },
});
