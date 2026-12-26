import { layer } from '@effect/vitest';
import { Effect } from 'effect';
import { TestClock } from 'effect/testing';
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing';
import { Locator, TestHost } from 'effect/ui/testing';
import { expect } from 'vitest';

import { WatchMenus } from '../kit/overlays/contextMenu.ts';
import { ActionMenu } from './ActionMenu.ts';

const props = {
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
  it.effect('typing marks a row by the name it shows, and no other row by a hotkey', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ActionMenu, props);
      const highlighted = Locator.attr('data-highlighted', '');

      yield* play.mounted(WatchMenus, { kind: 'file', index: 0, byKey: false, anchor });
      yield* play.keydown(HtmlLocator.role('menu'), 'o');
      yield* play.expect(highlighted).toHaveCount(0);
      yield* TestClock.adjust('2 seconds');
      yield* play.keydown(HtmlLocator.role('menu'), 'p');
      yield* play.expect(highlighted).toHaveText('Path');
      expect(play.root.emitted).toEqual([{ _tag: 'OpenedMenu' }]);
    }),
  );
});
