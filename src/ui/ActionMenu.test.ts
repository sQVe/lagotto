import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Menu } from 'effect/ui/kit';
import { Story } from 'effect/ui/testing';

import { WatchMenus } from '../kit/overlays/contextMenu.ts';
import { ActionMenu, ActionMenuMessage, CopyText } from './ActionMenu.ts';

const props = {
  paths: ['src/one.ts', 'two.ts'],
  branch: 'topic',
  closed: [],
  viewed: [],
  deleted: [],
  alone: undefined,
  listed: [0, 1],
  waiting: [],
  shown: [],
  folds: { open: true, closed: false },
  folderFolds: { open: false, closed: true },
};

const anchor = { x: 0, y: 0, width: 0, height: 0 };

const open = (kind: 'file' | 'selection' | 'branch', index = 0) =>
  ActionMenuMessage.OpenedMenu({ menu: { kind, index, byKey: false, anchor } });

it.effect.each([
  ['file', 0, 'path', 'src/one.ts'],
  ['file', 0, 'name', 'one.ts'],
  ['file', 1, 'path', 'two.ts'],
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
  ['file', 'viewed', { _tag: 'ToggledViewed', index: 1 }],
  ['file', 'editor', { _tag: 'PickedEditor', index: 1 }],
  ['file', 'only', { _tag: 'PickedOnly', index: 1 }],
  ['file', 'review', { _tag: 'ToggledReview', index: 1 }],
  ['file', 'putOff', { _tag: 'PutOff', index: 1 }],
  ['file', 'collapseAll', { _tag: 'FoldedFiles', closed: true }],
  ['file', 'expandAll', { _tag: 'FoldedFiles', closed: false }],
  ['selection', 'selection', { _tag: 'CopiedSelection' }],
  ['selection', 'editorAtLines', { _tag: 'PickedEditor' }],
  ['selection', 'lines', { _tag: 'MarkedSelection' }],
] as const)('leaves the action of %s to the diff', ([kind, action, event]) =>
  Effect.gen(function* () {
    const story = yield* Story.make(ActionMenu, props);

    story.send(open(kind, 1)).emitted({ _tag: 'OpenedMenu' });
    story.send(ActionMenuMessage.PickedAction({ action }));
    story.emitted(event);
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
  [0, ['Copy', 'Open in editor']],
  [1, ['Copy', 'Open in editor', 'Mark selected lines as viewed']],
  [2, ['Copy', 'Open in editor', 'Mark selected lines as not viewed']],
] as const)('a selection of kind %i offers what fits its lines', ([index, labels]) =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ActionMenu, props);

    scene.expectMount(WatchMenus({ open: false }));
    scene.mounted(WatchMenus, { kind: 'selection', index, byKey: false, anchor });
    scene.emitted({ _tag: 'OpenedMenu' });
    scene.expect(HtmlLocator.role('menuitem')).toHaveCount(labels.length);

    for (const name of labels) {
      scene.expect(HtmlLocator.role('menuitem', { name: new RegExp(name, 'u') })).toExist();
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
  ['in Files', [], ['Add to Review']],
  ['last in Review', [1, 0], ['Remove from Review']],
  ['before another in Review', [0, 1], ['Remove from Review', 'Put off']],
] as const)('a file that is %s offers the moves that change something', ([, waiting, names]) =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ActionMenu, { ...props, waiting });
    const moves = HtmlLocator.role('menuitem', { name: /Review|Put off/u });

    scene.expectMount(WatchMenus({ open: false }));
    scene.mounted(WatchMenus, { kind: 'file', index: 0, byKey: false, anchor });
    scene.emitted({ _tag: 'OpenedMenu' });
    scene.expect(moves).toHaveCount(names.length);

    for (const name of names) {
      scene.expect(HtmlLocator.role('menuitem', { name: new RegExp(name, 'u') })).toExist();
    }
  }),
);

it.effect('dims the command for all files that would do nothing', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ActionMenu, props);
    const action = (name: string) => scene.expect(HtmlLocator.role('menuitem', { name }));

    scene.expectMount(WatchMenus({ open: false }));
    scene.mounted(WatchMenus, { kind: 'file', index: 0, byKey: false, anchor });
    scene.emitted({ _tag: 'OpenedMenu' });
    action('Collapse all files').toHaveAttribute('aria-disabled', false);
    action('Expand all files').toHaveAttribute('aria-disabled', 'true');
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
