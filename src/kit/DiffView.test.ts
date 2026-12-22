import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlPlay, HtmlScene } from 'effect/ui/html/testing';
import { TestHost } from 'effect/ui/testing';
import { expect } from 'vitest';

import { DiffView, Pages, RenderDiff, pageRequest } from './DiffView.ts';

const props = {
  files: [
    { path: 'a', first: 0, pages: [1], kind: 'new', label: 'Added', additions: 1, deletions: 0 },
  ],
  listed: [0],
  act: 'jump' as const,
  target: 0,
  sequence: 0,
};

it.effect('hands the patch to Pierre', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(DiffView, props);
    scene.expectMount(RenderDiff(props));
  }),
);

it.effect('mounts the diff viewer', () =>
  Effect.gen(function* () {
    const play = yield* HtmlPlay.make(DiffView, props);
    yield* play.expectMount(RenderDiff(props));
  }).pipe(
    Effect.provide(TestHost.layer()),
    Effect.provideService(Pages, { read: () => Effect.never }),
  ),
);

it('settles queued reads on eviction and skips work after unmount', async () => {
  const controller = new AbortController();
  const pending = pageRequest(controller.signal, () => undefined);
  controller.abort();
  await expect(pending).rejects.toThrow('Page evicted');

  const late = pageRequest(controller.signal, () => {
    throw new Error('Already cancelled');
  });

  await expect(late).rejects.toThrow('Page evicted');
});
