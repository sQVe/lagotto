import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlPlay, HtmlScene } from 'effect/ui/html/testing';
import { TestHost } from 'effect/ui/testing';

import { DiffView, Pages, RenderDiff } from './DiffView.ts';

const props = {
  files: [{ path: 'a', first: 0, pages: [1], kind: 'new', label: 'Added' }],
  jump: 0,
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
