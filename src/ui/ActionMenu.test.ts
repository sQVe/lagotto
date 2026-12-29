import { it } from '@effect/vitest';
import { Effect, Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Menu } from 'effect/ui/kit';
import { Story } from 'effect/ui/testing';

import { foundLine } from '../../tests/reviewStories.ts';
import { OpenedMenu, WatchMenus } from '../kit/overlays/contextMenu.ts';
import { ActionMenu, ActionMenuMessage, CopyText } from './ActionMenu.ts';
import { selectionIndex } from './DiffView/partMarks/selectionMenu.ts';
import { matchList } from './textSearch/matchList.ts';

const props = {
  folder: '/work/shop',
  paths: ['src/one.ts', 'two.ts'],
  branch: 'topic',
  closed: [],
  viewed: [],
  deleted: [],
  alone: undefined,
  listed: [0, 1],
  waiting: [],
  queued: [],
  unread: [],
  clearable: 0,
  selection: [],
  shown: [],
  views: [],
  shownBeside: undefined,
  folderFolds: { open: false, closed: true },
};

const anchor = { x: 0, y: 0, width: 0, height: 0 };

const open = (kind: 'file' | 'selection' | 'aside' | 'branch', index = 0) =>
  ActionMenuMessage.OpenedMenu({ menu: { kind, index, byKey: false, anchor } });

it.effect.each([
  ['file', 0, 'path', '/work/shop/src/one.ts'],
  ['file', 0, 'name', 'one.ts'],
  ['file', 1, 'path', '/work/shop/two.ts'],
  ['file', 1, 'name', 'two.ts'],
  ['branch', 0, 'branch', 'topic'],
] as const)('the menu of %s %i copies its %s', ([kind, index, action, text]) =>
  Effect.gen(function* () {
    const story = yield* Story.make(ActionMenu, props);

    story.send(open(kind, index)).emitted({ _tag: 'OpenedMenu' });
    story.send(ActionMenuMessage.PickedAction({ action }));
    story.emitted({ _tag: 'StartedCopy' });
    story.expectExact(CopyText.make({ text })).resolve(CopyText, ActionMenuMessage.CopiedText());
  }),
);

it.effect.each([
  ['file', 'fold', { _tag: 'ToggledFile', index: 1 }],
  ['file', 'whole', { _tag: 'TurnedWhole', index: 1 }],
  ['file', 'view', { _tag: 'TurnedView', index: 1 }],
  ['file', 'viewed', { _tag: 'ToggledViewed', index: 1 }],
  ['file', 'wholeBeside', { _tag: 'TurnedWholeBeside', index: 1 }],
  ['file', 'viewBeside', { _tag: 'TurnedViewBeside', index: 1 }],
  ['file', 'viewedBeside', { _tag: 'ToggledViewedBeside', index: 1 }],
  ['file', 'editor', { _tag: 'PickedEditor', index: 1 }],
  ['file', 'only', { _tag: 'PickedOnly', index: 1 }],
  ['file', 'review', { _tag: 'ToggledReview', index: 1 }],
  ['file', 'putOff', { _tag: 'PutOff', index: 1 }],
  ['selection', 'selection', { _tag: 'CopiedSelection' }],
  ['aside', 'selection', { _tag: 'CopiedBeside' }],
  ['aside', 'commentBeside', { _tag: 'CommentedBeside' }],
  ['selection', 'editorAtLines', { _tag: 'PickedEditor' }],
  ['selection', 'comment', { _tag: 'CommentedSelection' }],
  ['selection', 'lines', { _tag: 'MarkedSelection' }],
] as const)('leaves the action of %s to the diff', ([kind, action, event]) =>
  Effect.gen(function* () {
    const story = yield* Story.make(ActionMenu, props);

    story.send(open(kind, 1)).emitted({ _tag: 'OpenedMenu' });
    story.send(ActionMenuMessage.PickedAction({ action }));
    story.emitted(event);
  }),
);

it.effect.each(['/.git', '/.bare'])('the menu of a project in the root copies %s as /', (path) =>
  Effect.gen(function* () {
    const story = yield* Story.make(ActionMenu, props);
    const menu = { kind: 'project' as const, index: 0, path, byKey: false, anchor };

    story.send(ActionMenuMessage.OpenedMenu({ menu })).emitted({ _tag: 'OpenedMenu' });
    story.send(ActionMenuMessage.PickedAction({ action: 'projectPath' }));
    story.emitted({ _tag: 'StartedCopy' });
    story.expectExact(CopyText.make({ text: '/' }));
    story.resolve(CopyText, ActionMenuMessage.CopiedText());
  }),
);

it.effect('the menu of a project copies where it is, and leads to its settings', () =>
  Effect.gen(function* () {
    const folder = '/code/shop/.git';
    const story = yield* Story.make(ActionMenu, props);
    const menu = { kind: 'project' as const, index: 0, path: folder, byKey: false, anchor };

    story.send(ActionMenuMessage.OpenedMenu({ menu })).emitted({ _tag: 'OpenedMenu' });
    story.send(ActionMenuMessage.PickedAction({ action: 'projectPath' }));
    story.emitted({ _tag: 'StartedCopy' });
    story.expectExact(CopyText.make({ text: '/code/shop' }));
    story.resolve(CopyText, ActionMenuMessage.CopiedText());
    story.send(ActionMenuMessage.PickedAction({ action: 'projectSettings' }));
    story.emitted({ _tag: 'PickedProjectSettings', folder });
  }),
);

it.effect('the menu of a project removes it', () =>
  Effect.gen(function* () {
    const folder = '/code/shop/.git';
    const story = yield* Story.make(ActionMenu, props);
    const menu = { kind: 'project' as const, index: 0, path: folder, byKey: false, anchor };

    story.send(ActionMenuMessage.OpenedMenu({ menu })).emitted({ _tag: 'OpenedMenu' });
    story.send(ActionMenuMessage.PickedAction({ action: 'removeProject' }));
    story.emitted({ _tag: 'PickedRemoveProject', folder });
  }),
);

it.effect('reports a new menu and a failed copy', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ActionMenu, props);

    story.send(open('branch')).emitted({ _tag: 'OpenedMenu' });
    story.send(ActionMenuMessage.PickedAction({ action: 'branch' }));
    story.emitted({ _tag: 'StartedCopy' });
    story.resolve(CopyText, ActionMenuMessage.FailedCopy()).emitted({ _tag: 'FailedCopy' });
  }),
);

it.effect.each([
  [
    { marked: 'none', commentable: false, named: false },
    ['Copy', 'Copy with place', 'Open in editor'],
  ],
  [
    { marked: 'none', commentable: false, named: true },
    ['Copy', 'Copy with place', 'Open in editor', 'Show definition and uses'],
  ],
  [
    { marked: 'some', commentable: false, named: false },
    ['Copy', 'Copy with place', 'Open in editor', 'Mark selected lines as viewed'],
  ],
  [
    { marked: 'viewed', commentable: false, named: false },
    ['Copy', 'Copy with place', 'Open in editor', 'Mark selected lines as not viewed'],
  ],
  [
    { marked: 'none', commentable: true, named: false },
    ['Copy', 'Copy with place', 'Open in editor', 'Comment'],
  ],
  [
    { marked: 'viewed', commentable: true, named: false },
    ['Copy', 'Copy with place', 'Open in editor', 'Comment', 'Mark selected lines as not viewed'],
  ],
] as const)('offers what a selection of %o can do', ([selection, labels]) =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ActionMenu, props);

    scene.expectMount(WatchMenus({ open: false }));
    const index = selectionIndex(selection);

    scene.mounted(WatchMenus, { kind: 'selection', index, byKey: false, anchor });
    scene.emitted({ _tag: 'OpenedMenu' });
    scene.expect(HtmlLocator.role('menuitem')).toHaveCount(labels.length);

    for (const name of labels) {
      scene.expect(HtmlLocator.role('menuitem', { name: new RegExp(name, 'u') })).toExist();
    }
  }),
);

it.effect.each([
  [false, false, ['Copy', 'Copy with place']],
  [true, false, ['Copy', 'Copy with place', 'Comment']],
  [true, true, ['Copy', 'Copy with place', 'Show definition and uses', 'Comment']],
] as const)(
  'beside the diff, a selection with room for a comment (%s) and on a name (%s) offers %o',
  ([commentable, named, labels]) =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ActionMenu, props);
      const index = selectionIndex({ marked: 'viewed', commentable, named });

      scene.expectMount(WatchMenus({ open: false }));
      scene.mounted(WatchMenus, { kind: 'aside', index, byKey: false, anchor });
      scene.emitted({ _tag: 'OpenedMenu' });
      scene.expect(HtmlLocator.role('menuitem')).toHaveCount(labels.length);

      for (const name of labels) {
        scene.expect(HtmlLocator.role('menuitem', { name: new RegExp(`^${name}`, 'u') })).toExist();
      }
    }),
);

it.effect('a file that is not in the diff cannot be expanded there', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ActionMenu, { ...props, listed: [1], shown: ['part'] });

    scene.expectMount(WatchMenus({ open: false }));
    scene.mounted(WatchMenus, { kind: 'file', index: 0, byKey: false, anchor });
    scene.emitted({ _tag: 'OpenedMenu' });
    scene.expect(HtmlLocator.role('menuitem', { name: 'Collapse file' })).toBeAbsent();
    scene.expect(HtmlLocator.role('menuitem', { name: 'Show the whole file' })).toBeAbsent();
  }),
);

it.effect.each([
  [null, []],
  ['part', ['Show the whole file']],
  ['whole', ['Hide unchanged code']],
] as const)('a file that shows %s of its code offers the other', ([shown, names]) =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ActionMenu, { ...props, shown: [shown] });
    const others = 11;

    scene.expectMount(WatchMenus({ open: false }));
    scene.mounted(WatchMenus, { kind: 'file', index: 0, byKey: false, anchor });
    scene.emitted({ _tag: 'OpenedMenu' });
    scene.expect(HtmlLocator.role('menuitem')).toHaveCount(others + names.length);

    for (const name of names) {
      scene.expect(HtmlLocator.role('menuitem', { name })).toExist();
    }
  }),
);

it.effect.each([
  ['rendered', 'Show source'],
  ['source', 'Show preview'],
] as const)('a file drawn as %s offers the other view', ([view, name]) =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ActionMenu, { ...props, views: [view, null] });
    const item = HtmlLocator.role('menuitem', { name });

    scene.expectMount(WatchMenus({ open: false }));
    scene.mounted(WatchMenus, { kind: 'file', index: 0, byKey: false, anchor });
    scene.emitted({ _tag: 'OpenedMenu' }).expect(item).toExist();
    scene.mounted(WatchMenus, { kind: 'file', index: 1, byKey: false, anchor });
    scene.emitted({ _tag: 'OpenedMenu' }).expect(item).toBeAbsent();
  }),
);

it.effect('the menu of the file beside the diff is about what shows there', () =>
  Effect.gen(function* () {
    const shownBeside = { index: 0, shown: 'whole', view: 'source', opened: [] } as const;
    // A filter leaves the file out of the diff, but not out of the queue.
    const inDiff = { shown: ['part' as const], views: ['rendered' as const], queued: [0] };
    const scene = yield* HtmlScene.make(ActionMenu, { ...props, ...inDiff, shownBeside });
    const menu = { kind: 'file', index: 0, aside: true, byKey: false, anchor } as const;

    scene.expectMount(WatchMenus({ open: false }));
    scene.mounted(WatchMenus, menu).emitted({ _tag: 'OpenedMenu' });

    for (const name of [
      'Mark as viewed',
      'Move back to Files',
      'Hide unchanged code',
      'Show preview',
    ]) {
      scene.expect(HtmlLocator.role('menuitem', { name })).toExist();
    }

    scene.expect(HtmlLocator.role('menuitem', { name: /Collapse|Show only/u })).toBeAbsent();
  }),
);

it.effect.each([
  ['in Files', [], ['Add to queue']],
  ['last in the queue', [1, 0], ['Move back to Files']],
  ['before another in the queue', [0, 1], ['Move back to Files', 'Move to end of queue']],
] as const)('a file that is %s offers the moves that change something', ([, waiting, names]) =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ActionMenu, { ...props, waiting });
    const moves = HtmlLocator.role('menuitem', { name: /queue|back to Files/u });

    scene.expectMount(WatchMenus({ open: false }));
    scene.mounted(WatchMenus, { kind: 'file', index: 0, byKey: false, anchor });
    scene.emitted({ _tag: 'OpenedMenu' });
    scene.expect(moves).toHaveCount(names.length);

    for (const name of names) {
      scene.expect(HtmlLocator.role('menuitem', { name: new RegExp(name, 'u') })).toExist();
    }
  }),
);

it.effect.each([
  ['in Files', { selection: [0, 1] }, ['Add 2 files to queue']],
  ['in the queue', { selection: [0, 1], waiting: [0, 1] }, ['Move 2 files back to Files']],
  [
    'in the queue and Done',
    { selection: [0, 1], waiting: [1, 2], unread: [0] },
    ['Add 2 files to queue', 'Move 1 file to end of queue', 'Put 2 files back in Files'],
  ],
  ['not selected', { selection: [1, 2], unread: [0] }, ['Add to queue', 'Put back in Files']],
] as const)('the menu of files %s moves them together', ([, marked, names]) =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ActionMenu, { ...props, ...marked });

    scene.expectMount(WatchMenus({ open: false }));
    scene.mounted(WatchMenus, { kind: 'file', index: 0, byKey: false, anchor });
    scene.emitted({ _tag: 'OpenedMenu' });

    const moves = HtmlLocator.role('menuitem', { name: /queue|back (?:in|to) Files/u });

    scene.expect(moves).toHaveCount(names.length);

    for (const name of names) {
      scene.expect(HtmlLocator.role('menuitem', { name: new RegExp('^' + name, 'u') })).toExist();
    }
  }),
);

it.effect.each([
  ['reviewAll', [0, 1], { _tag: 'ToggledReview' }],
  ['putOffAll', [0, 1], { _tag: 'PutOff' }],
  ['putBack', [0, 1], { _tag: 'PutBack', files: [0, 1] }],
  ['putBack', [1, 2], { _tag: 'PutBack', files: [0] }],
] as const)('%s with %j selected is about the right files', ([action, selection, event]) =>
  Effect.gen(function* () {
    const story = yield* Story.make(ActionMenu, { ...props, selection, unread: [0] });

    story.send(open('file')).emitted({ _tag: 'OpenedMenu' });
    story.send(ActionMenuMessage.PickedAction({ action })).emitted(event);
  }),
);

it.effect('dims the command for all folders that would do nothing', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ActionMenu, props);
    const action = (name: string) => scene.expect(HtmlLocator.role('menuitem', { name }));

    scene.expectMount(WatchMenus({ open: false }));
    scene.mounted(WatchMenus, { kind: 'folder', index: 0, path: 'src/', byKey: false, anchor });
    scene.emitted({ _tag: 'OpenedMenu' });
    action('Collapse all folders').toHaveAttribute('aria-disabled', 'true');
    action('Expand all folders').toHaveAttribute('aria-disabled', false);
  }),
);

it.effect.each([
  [
    'in the diff',
    {},
    [
      ['Open', ['Beside diffO', 'In editorE']],
      ['Copy', ['Path', 'File name']],
      ['Review', ['Mark as viewedM', 'Comment on fileShiftC', 'Add to queueQ']],
      ['Display', ['Collapse file', 'Show the whole file', 'Show source']],
      ['Filter', ['Show only this file', 'Hide this file', 'Hide *.ts files']],
    ],
  ],
  [
    'beside the diff',
    { aside: true },
    [
      ['Open', ['In editor']],
      ['Copy', ['Path', 'File name']],
      ['Review', ['Mark as viewed', 'Add to queue']],
      ['Display', ['Hide unchanged code', 'Show preview']],
    ],
  ],
] as const)('names what the actions of a file %s are for', ([, place, groups]) =>
  Effect.gen(function* () {
    const shownBeside = { index: 0, shown: 'whole', view: 'source', opened: [] } as const;
    const inDiff = { shown: ['part' as const], views: ['rendered' as const] };
    const scene = yield* HtmlScene.make(ActionMenu, { ...props, ...inDiff, shownBeside });

    scene.expectMount(WatchMenus({ open: false }));
    scene.mounted(WatchMenus, { kind: 'file', index: 0, byKey: false, anchor, ...place });
    scene.emitted({ _tag: 'OpenedMenu' });
    scene.expect(HtmlLocator.role('group')).toHaveCount(groups.length);

    for (const [name, rows] of groups) {
      scene.expect(HtmlLocator.role('group', { name })).toHaveText(rows.join(''));
    }
  }),
);

const MatchesMessage = UiSchema.TaggedEnum({ ClickedMatch: {} });

const Matches = Html.component({
  name: 'Matches',
  model: Schema.Struct({}),
  message: MatchesMessage,
}).make({
  init: () => ({}),
  update: ({ model }) => model,
  view: (h) =>
    matchList(h, {
      files: [{ path: 'src/one.ts' }],
      lines: [foundLine(0, 3)],
      at: 0,
      open: [],
      turned: () => MatchesMessage.ClickedMatch(),
      picked: () => MatchesMessage.ClickedMatch(),
    }),
});

it.effect('a file among the matches of a search can be hidden from its menu', () =>
  Effect.gen(function* () {
    // The area showed the file before the search took its place.
    const shownBeside = { index: 0, shown: 'whole', view: 'source', opened: [] } as const;
    const matches = yield* HtmlScene.make(Matches, {});
    const scene = yield* HtmlScene.make(ActionMenu, { ...props, shownBeside });
    const row = matches.get(HtmlLocator.role('button', { name: 'src/one.ts, 1 match' }));

    const menu = yield* Schema.decodeUnknownEffect(OpenedMenu)({
      kind: row.attrs?.['data-menu'],
      index: Number(row.attrs?.['data-menu-index']),
      aside: true,
      byKey: false,
      anchor,
    });

    scene.expectMount(WatchMenus({ open: false }));
    scene.mounted(WatchMenus, menu).emitted({ _tag: 'OpenedMenu' });

    const groups = [
      ['Open', ['In editor']],
      ['Copy', ['Path', 'File name']],
      ['Review', ['Mark as viewed', 'Add to queue']],
      ['Filter', ['Show only this file', 'Hide this file', 'Hide *.ts files']],
    ] as const;

    for (const [name, rows] of groups) {
      scene.expect(HtmlLocator.role('group', { name })).toHaveText(rows.join(''));
    }

    scene.expect(HtmlLocator.role('group')).toHaveCount(groups.length);
    scene.childEmit(Menu, { _tag: 'Picked', value: 'hide' });
    scene.emitted({ _tag: 'HidFiles', pattern: 'src/one.ts' });
  }),
);

it.effect.each([
  'Open file beside diff O',
  'Open in editor E',
  'Copy path',
  'Copy file name',
  'Show only this file',
])('a screen reader hears “%s” without its group', (name) =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ActionMenu, props);

    scene.expectMount(WatchMenus({ open: false }));
    scene.mounted(WatchMenus, { kind: 'file', index: 0, byKey: false, anchor });
    scene.emitted({ _tag: 'OpenedMenu' });
    scene.expect(HtmlLocator.role('menuitem', { name })).toExist();
  }),
);

it.effect('dims the editor for a deleted file', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ActionMenu, { ...props, deleted: [0] });
    const editor = HtmlLocator.role('menuitem', { name: /^Open in editor/u });

    scene.expectMount(WatchMenus({ open: false }));
    scene.mounted(WatchMenus, { kind: 'file', index: 0, byKey: false, anchor });
    scene.emitted({ _tag: 'OpenedMenu' });
    scene.expect(editor).toHaveAttribute('aria-disabled', 'true');
  }),
);

it.effect('the hotkey copies the selection and closes the menu', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ActionMenu, props);
    const press = { key: 'c', ctrl: true, modal: true };

    scene.expectMount(WatchMenus({ open: false }));
    scene.mounted(WatchMenus, { kind: 'selection', index: 0, byKey: false, anchor });
    scene.emitted({ _tag: 'OpenedMenu' });
    scene.expect(HtmlLocator.role('menu')).toHaveCount(1);
    scene.fireDocument('keydown', press);
    scene.emitted({ _tag: 'CopiedSelection' });
    scene.expect(HtmlLocator.role('menu')).toHaveCount(0);
  }),
);

it.effect.each([
  ['src/ui/view.test.ts', 'hide', 'src/ui/view.test.ts'],
  ['src/ui/view.test.ts', 'hideAlike', '*.test.ts'],
  ['README.md', 'hide', '/README.md'],
] as const)('hides from the menu of the file %s with %s', ([path, action, pattern]) =>
  Effect.gen(function* () {
    const story = yield* Story.make(ActionMenu, { ...props, paths: [path] });

    story.send(open('file')).emitted({ _tag: 'OpenedMenu' });
    story.send(ActionMenuMessage.PickedAction({ action }));
    story.emitted({ _tag: 'HidFiles', pattern });
  }),
);

it.effect('offers to hide a folder, and nothing else', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ActionMenu, props);
    const menu = { kind: 'folder' as const, index: 0, path: 'src/ui/', byKey: false, anchor };

    scene.expectMount(WatchMenus({ open: false }));
    scene.mounted(WatchMenus, menu).emitted({ _tag: 'OpenedMenu' });
    scene.expect(HtmlLocator.role('menuitem', { name: /^Hide/u })).toHaveCount(1);
    scene.expect(HtmlLocator.role('menuitem', { name: 'Hide this folder' })).toExist();
    scene.childEmit(Menu, { _tag: 'Picked', value: 'hide' });
    scene.emitted({ _tag: 'HidFiles', pattern: 'src/ui/' });
  }),
);

it.effect('a folder offers to fold all folders, and dims what would do nothing', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ActionMenu, props);
    const action = (name: string) => scene.expect(HtmlLocator.role('menuitem', { name }));
    const menu = { kind: 'folder' as const, index: 0, path: 'src/ui/', byKey: false, anchor };

    scene.expectMount(WatchMenus({ open: false }));
    scene.mounted(WatchMenus, menu).emitted({ _tag: 'OpenedMenu' });
    action('Collapse all folders').toHaveAttribute('aria-disabled', 'true');
    action('Expand all folders').toHaveAttribute('aria-disabled', false);
    scene.childEmit(Menu, { _tag: 'Picked', value: 'expandFolders' });
    scene.emitted({ _tag: 'FoldedFolders', closed: false });
    scene.childEmit(Menu, { _tag: 'Picked', value: 'collapseFolders' });
    scene.emitted({ _tag: 'FoldedFolders', closed: true });
  }),
);

it.effect('offers to hide files alike only when the name has an ending', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ActionMenu, { ...props, paths: ['LICENSE'] });

    scene.expectMount(WatchMenus({ open: false }));
    scene.mounted(WatchMenus, { kind: 'file', index: 0, byKey: false, anchor });
    scene.emitted({ _tag: 'OpenedMenu' });
    scene.expect(HtmlLocator.role('menuitem', { name: /^Hide/u })).toHaveCount(1);
  }),
);

it.effect.each([
  ['Queue/', 'emptyReview', { _tag: 'PutBack', files: [1, 0] }],
  ['Files/', 'clear', { _tag: 'PickedClear' }],
  ['Files/', 'collapseFolders', { _tag: 'FoldedFolders', closed: true }],
  ['Done/', 'putBackAll', { _tag: 'PutBack', files: [2] }],
] as const)('the heading %s does %s with its files', ([path, action, event]) =>
  Effect.gen(function* () {
    const menu = { kind: 'heading' as const, index: 0, path, byKey: false, anchor };
    const story = yield* Story.make(ActionMenu, { ...props, waiting: [1, 0], unread: [2] });

    story.send(ActionMenuMessage.OpenedMenu({ menu })).emitted({ _tag: 'OpenedMenu' });
    story.send(ActionMenuMessage.PickedAction({ action }));
    story.emitted(event);
  }),
);

it.effect.each([
  ['Queue/', 'Move all back to Files'],
  ['Files/', 'Clear the rest'],
  ['Done/', 'Put back files not read'],
  ['Files/Code/', undefined],
] as const)('the menu of the heading %s has what its list can do', ([path, own]) =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ActionMenu, props);
    const folds = ['Collapse all folders', 'Expand all folders'];
    const names = own === undefined ? folds : [own, ...folds];

    scene.expectMount(WatchMenus({ open: false }));
    scene.mounted(WatchMenus, { kind: 'heading', index: 0, path, byKey: false, anchor });
    scene.emitted({ _tag: 'OpenedMenu' });
    scene.expect(HtmlLocator.role('menuitem')).toHaveCount(names.length);

    for (const name of names) {
      scene.expect(HtmlLocator.role('menuitem', { name: new RegExp(name, 'u') })).toExist();
    }
  }),
);

it.effect('copying from a later gap menu does not repeat the previous action', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ActionMenu, props);
    const menu = { kind: 'gap', index: 40, byKey: false, anchor } as const;

    scene.expectMount(WatchMenus({ open: false }));
    scene.mounted(WatchMenus, menu).emitted({ _tag: 'OpenedMenu' });
    scene.childEmit(Menu, { _tag: 'Picked', value: 'gap' });
    scene.expectMount(WatchMenus({ open: false, activate: true }));
    scene.mounted(WatchMenus, null);
    scene.mounted(WatchMenus, menu).emitted({ _tag: 'OpenedMenu' });
    scene.expectMount(WatchMenus({ open: true }));
    scene.fireDocument('keydown', { key: 'c', ctrl: true, modal: true });
    scene.emitted({ _tag: 'CopiedSelection' });
    scene.expectMount(WatchMenus({ open: false }));
  }),
);
