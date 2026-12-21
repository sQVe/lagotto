import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlPlay, HtmlScene } from 'effect/ui/html/testing';
import { TestHost } from 'effect/ui/testing';

import { DiffView, RenderDiff } from './DiffView.ts';

const props = { patch: 'diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1 +1 @@\n-a\n+b\n' };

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
  }).pipe(Effect.provide(TestHost.layer())),
);
