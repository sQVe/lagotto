import { it } from '@effect/vitest';
import { Deferred, Effect, Fiber } from 'effect';
import { HtmlPlay, HtmlScene } from 'effect/ui/html/testing';
import { TestHost } from 'effect/ui/testing';
import { expect } from 'vitest';

import { DiffView, RenderDiff, Reported } from './DiffView.ts';
import { Pages, serveBatch } from './pageReaders.ts';
import { pageRequest } from './pageRequest.ts';

const props = {
  version: 0,
  files: [
    {
      path: 'a',
      status: 'A',
      first: 0,
      pages: [1],
      kind: 'new',
      label: 'Added',
      additions: 1,
      deletions: 0,
    },
  ],
  listed: [0],
  viewed: [],
  finishing: [],
  parts: [],
  cleared: [],
  changed: [],
  newer: [],
  updated: [],
  rendered: true,
  layout: 'automatic' as const,
  wrap: true,
  font: '',
  textSize: 13,
  tabWidth: 4,
  commentKey: 'shiftEnter' as const,
  hideWhitespace: true,
  exposed: [],
  comments: [],
  act: 'visit' as const,
  target: 0,
  sequence: 0,
};

const lineOf = (line: number) => ({ old: [], new: [[line, line] as const] });

it.effect('hands the patch to Pierre', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(DiffView, props);
    scene.expectMount(RenderDiff(props));
  }),
);

it.effect('leaves out what is reported about another version, whose files have other numbers', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(DiffView, { ...props, version: 1 });
    const message = { _tag: 'ToggledWhitespace' as const, index: 0 };

    scene.expectMount(RenderDiff({ ...props, version: 1 }));
    scene.mounted(RenderDiff, Reported.Reported({ version: 0, message }));
    scene.mounted(RenderDiff, Reported.Reported({ version: 1, message }));
    scene.emitted(message);
  }),
);

it.effect('takes what the reader writes in an older version, with the lines of the newer one', () =>
  Effect.gen(function* () {
    const now = {
      kind: 'lines' as const,
      id: 'one',
      index: 1,
      text: 'Why',
      lines: lineOf(5),
      under: 'new' as const,
    };

    const newer = { ...props, version: 1, comments: [now] };
    const scene = yield* HtmlScene.make(DiffView, newer);
    const typed = { ...now, index: 0, lines: lineOf(3), text: 'Why not' };
    const message = { _tag: 'ChangedComment' as const, comment: typed };

    scene.expectMount(RenderDiff(newer));
    scene.mounted(RenderDiff, Reported.Reported({ version: 0, message }));
    scene.emitted({ ...message, comment: { ...now, text: 'Why not' } });
  }),
);

it.effect('keeps what the reader writes in an older version when its file is gone', () =>
  Effect.gen(function* () {
    const newer = { ...props, version: 1 };
    const scene = yield* HtmlScene.make(DiffView, newer);

    const comment = {
      kind: 'lines' as const,
      id: 'one',
      index: 0,
      text: 'Why',
      lines: lineOf(3),
      under: 'new' as const,
    };

    const message = { _tag: 'ChangedComment' as const, comment };

    scene.expectMount(RenderDiff(newer));
    scene.mounted(RenderDiff, Reported.Reported({ version: 0, message }));
    scene.emitted({ ...message, comment: { ...comment, index: -1 } });
  }),
);

it.effect('passes on a comment that is asked for on an older version still on screen', () =>
  Effect.gen(function* () {
    const newer = { ...props, version: 1 };
    const scene = yield* HtmlScene.make(DiffView, newer);
    const message = { _tag: 'PressedComment' as const };

    scene.expectMount(RenderDiff(newer));
    scene.mounted(RenderDiff, Reported.Reported({ version: 0, message }));
    scene.emitted(message);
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

it.effect('settles each page in a batch independently when one page fails', () =>
  Effect.gen(function* () {
    const first = Promise.withResolvers<string>();
    const second = Promise.withResolvers<string>();

    yield* serveBatch([
      { index: 1, content: 'page', resolve: first.resolve, reject: first.reject },
      { index: -1, content: 'page', resolve: second.resolve, reject: second.reject },
    ]);

    expect(yield* Effect.promise(() => first.promise)).toBe('ok-1');
    const caught = yield* Effect.promise(() => second.promise.catch((error: unknown) => error));

    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toContain('Unknown');
  }).pipe(
    Effect.provideService(Pages, {
      read: () => Effect.never,
      readPages: (indices) =>
        Effect.succeed(
          indices.map((index) =>
            index < 0
              ? { ok: false as const, message: 'Unknown review page.' }
              : { ok: true as const, text: 'ok-' + index },
          ),
        ),
    }),
  ),
);

const makeController = () => new AbortController();

it.effect('interrupts a batch RPC only after all waiters abort', () =>
  Effect.gen(function* () {
    const interrupted = yield* Deferred.make<boolean>();
    const started = yield* Deferred.make<undefined>();
    const secondStarted = yield* Deferred.make<undefined>();
    const releaseSecond = yield* Deferred.make<string>();
    let calls = 0;

    const service = {
      read: () => Effect.never,
      readPages: (indices: readonly number[]) =>
        Effect.gen(function* () {
          calls++;

          if (calls === 1) {
            yield* Deferred.succeed(started, undefined);

            return yield* Effect.never.pipe(
              Effect.onInterrupt(() => Deferred.succeed(interrupted, true)),
            );
          }

          yield* Deferred.succeed(secondStarted, undefined);
          const text = yield* Deferred.await(releaseSecond);

          return indices.map((index) => ({ ok: true as const, text: text + '-' + index }));
        }),
    };

    const firstA = makeController();
    const firstB = makeController();
    const settledA = Promise.withResolvers<string>();
    const settledB = Promise.withResolvers<string>();

    const firstFiber = yield* serveBatch([
      {
        index: 1,
        content: 'page',
        signal: firstA.signal,
        resolve: settledA.resolve,
        reject: settledA.reject,
      },
      {
        index: 2,
        content: 'page',
        signal: firstB.signal,
        resolve: settledB.resolve,
        reject: settledB.reject,
      },
    ]).pipe(Effect.provideService(Pages, service), Effect.forkChild);

    yield* Deferred.await(started);
    firstA.abort();
    yield* Effect.yieldNow;
    expect(yield* Deferred.isDone(interrupted)).toBe(false);

    firstB.abort();
    expect(yield* Deferred.await(interrupted)).toBe(true);
    yield* Fiber.join(firstFiber);

    const secondA = makeController();
    const secondB = makeController();
    const resultA = Promise.withResolvers<string>();
    const resultB = Promise.withResolvers<string>();

    const secondFiber = yield* serveBatch([
      {
        index: 3,
        content: 'page',
        signal: secondA.signal,
        resolve: resultA.resolve,
        reject: resultA.reject,
      },
      {
        index: 4,
        content: 'page',
        signal: secondB.signal,
        resolve: resultB.resolve,
        reject: resultB.reject,
      },
    ]).pipe(Effect.provideService(Pages, service), Effect.forkChild);

    yield* Deferred.await(secondStarted);
    secondA.abort();
    yield* Deferred.succeed(releaseSecond, 'fresh');
    yield* Fiber.join(secondFiber);

    expect(yield* Effect.promise(() => resultB.promise)).toBe('fresh-4');
  }),
);
