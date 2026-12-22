import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { WatchMenus } from '../kit/contextMenu.ts';
import { ActionMenu, ActionMenuMessage, CopyText, WaitForNotice } from './ActionMenu.ts';

const props = { paths: ['src/one.ts', 'two.ts'], branch: 'topic', closed: [] };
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

    story.send(open(kind, index)).send(ActionMenuMessage.PickedAction({ action }));
    story.expectExact(CopyText.make({ text })).resolve(CopyText, ActionMenuMessage.CopiedText());
    expect(story.model.failed).toBe(false);
  }),
);

it.effect.each([
  ['file', 'fold', { _tag: 'ToggledFile', index: 1 }],
  ['selection', 'selection', { _tag: 'CopiedSelection' }],
] as const)('leaves the action of %s to the diff', ([kind, action, event]) =>
  Effect.gen(function* () {
    const story = yield* Story.make(ActionMenu, props);

    story.send(open(kind, 1)).send(ActionMenuMessage.PickedAction({ action }));
    story.emitted(event);
  }),
);

it.effect('says when copying failed for a while, or until the next menu opens', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ActionMenu, props);

    const fail = () => {
      story.send(open('branch')).send(ActionMenuMessage.PickedAction({ action: 'branch' }));
      story.resolve(CopyText, ActionMenuMessage.FailedCopy());
      expect(story.model.failed).toBe(true);
    };

    fail();
    story.resolve(WaitForNotice, ActionMenuMessage.CompletedNotice());
    expect(story.model.failed).toBe(false);
    fail();
    story.send(open('branch'));
    expect(story.model.failed).toBe(false);
    story.resolve(WaitForNotice, ActionMenuMessage.CompletedNotice());
  }),
);

it.effect('the hotkey copies the selection and closes the menu', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ActionMenu, props);
    const press = { key: 'c', ctrl: true, modal: true };

    scene.expectMount(WatchMenus({ open: false }));
    scene.mounted(WatchMenus, { kind: 'selection', index: 0, byKey: false, anchor });
    scene.expect(HtmlLocator.role('menu')).toHaveCount(1);
    scene.fireDocument('keydown', press);
    scene.emitted({ _tag: 'CopiedSelection' });
    scene.expect(HtmlLocator.role('menu')).toHaveCount(0);
  }),
);
