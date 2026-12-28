import { it } from '@effect/vitest';
import { Deferred, Effect, Fiber, Stream } from 'effect';
import { afterEach, beforeEach, expect, vi } from 'vitest';

import { RenderDiff } from './DiffView.ts';
import { nothingKept } from './kept/kept.ts';
import { Pages } from './pageReaders.ts';
import type { Readers, ReviewPane } from './reviewPane.ts';

type Attached = Awaited<ReturnType<Readers['attachments']['attach']>>;

/** What the drawn diff attaches files with, and the last file on its way. */
let attach: Readers['attachments']['attach'] | undefined;
let coming: Promise<Attached> | undefined;
let noteClosed = () => {};

// The real one needs a browser.
vi.mock(import('./viewport.ts'), () => ({
  viewport: (_root, _files, { attachments }) => {
    ({ attach } = attachments);

    return {
      names: {},
      compareWith: {},
      keep: () => nothingKept,
      writing: () => ({ texts: new Map() }),
      attaching: () => coming?.then(() => undefined),
      close: () => {
        noteClosed();
      },
    } as unknown as ReviewPane;
  },
}));

const pane = {
  append: () => {},
  addEventListener: () => {},
  removeEventListener: () => {},
  remove: () => {},
  toggleAttribute: () => {},
  querySelector: () => null,
};

beforeEach(() => {
  vi.stubGlobal('document', { createElement: () => pane });
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('cancelAnimationFrame', () => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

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
  aside: true,
  act: 'visit' as const,
  target: 0,
  sequence: 0,
};

/** The body of a mount is not in its type, and the test host runs none. */
interface Body {
  readonly run: (
    node: unknown,
    args: typeof props,
    changes: Stream.Stream<typeof props>,
    send: () => Effect.Effect<void>,
  ) => Effect.Effect<void, never, Pages>;
}

it.effect('files that are on their way when the diff closes still arrive', () =>
  Effect.gen(function* () {
    const answer = { path: '/data/server.log', isPicture: false };
    const drawn = yield* Deferred.make<undefined>();
    const asked = yield* Deferred.make<undefined>();
    const copied = yield* Deferred.make<Attached>();
    const closed = Promise.withResolvers<undefined>();
    const { run } = RenderDiff(props) as unknown as Body;

    noteClosed = () => {
      closed.resolve(undefined);
    };

    const changes = Stream.concat(
      Stream.fromEffectDrain(Deferred.succeed(drawn, undefined)),
      Stream.never,
    );

    const mounted = yield* run(pane, props, changes, () => Effect.void).pipe(
      Effect.provideService(Pages, {
        read: () => Effect.never,
        attachFile: () =>
          Effect.andThen(Deferred.succeed(asked, undefined), Deferred.await(copied)),
      }),
      Effect.forkChild,
    );

    yield* Deferred.await(drawn);
    const read = attach;

    // One after another, as a comment takes them.
    coming = read?.('one.log', new Uint8Array()).then(() => read('two.log', new Uint8Array()));
    yield* Deferred.await(asked);

    const closing = yield* Effect.forkChild(Fiber.interrupt(mounted));

    yield* Effect.promise(() => closed.promise);
    yield* Deferred.succeed(copied, answer);

    yield* Effect.promise(async () => {
      await expect(coming).resolves.toEqual(answer);
    });

    yield* Fiber.join(closing);
  }),
);
