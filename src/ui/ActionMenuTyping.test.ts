import { layer } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { expect } from 'vitest';

import { WatchMenus } from '../kit/overlays/contextMenu.ts';
import { ActionMenu } from './ActionMenu.ts';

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

layer(TestHost.layer(), { buildPerTest: true })('ActionMenu typing', (it) => {
  it.effect('goes one row at a time, also onto a dimmed one, where Enter runs nothing', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ActionMenu, { ...props, deleted: [0] });
      const highlighted = Locator.attr('data-highlighted', '');
      const menu = HtmlLocator.role('menu');

      yield* play.mounted(WatchMenus, { kind: 'file', index: 0, byKey: false, anchor });
      yield* play.keydown(menu, 'Home');
      yield* play.expect(highlighted).toHaveText('Beside diffO');
      yield* play.keydown(menu, 'ArrowDown');
      yield* play.expect(highlighted).toHaveText('In editorE');
      yield* play.keydown(highlighted, 'Enter');
      yield* play.keydown(menu, 'ArrowDown');
      yield* play.expect(highlighted).toHaveText('Path');
      yield* play.keydown(menu, 'ArrowUp');
      yield* play.expect(highlighted).toHaveText('In editorE');
      expect(play.root.emitted).toEqual([{ _tag: 'OpenedMenu' }]);
    }),
  );
});
