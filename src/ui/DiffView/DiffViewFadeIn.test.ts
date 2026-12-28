import { it } from '@effect/vitest';
import { Deferred, Effect, Fiber, Stream } from 'effect';
import { afterEach, beforeEach, expect, vi } from 'vitest';

import { RenderDiff } from './DiffView.ts';
import { nothingKept } from './kept/kept.ts';
import { Pages } from './pageReaders.ts';
import type { ReviewPane } from './reviewPane.ts';

type Given = typeof props & { readonly aside?: boolean };

/** The body of a mount is not in its type, and the test host runs none. */
interface Body {
  readonly run: (
    node: unknown,
    args: Given,
    changes: Stream.Stream<Given>,
    send: () => Effect.Effect<void>,
  ) => Effect.Effect<void, never, Pages>;
}

let code = Promise.withResolvers<undefined>();

// The real one needs a browser.
vi.mock(import('./viewport.ts'), () => ({
  viewport: () =>
    // SAFETY: a diff that only opens and closes asks for nothing else.
    ({
      names: {},
      compareWith: {},
      keep: () => nothingKept,
      writing: () => ({ texts: new Map() }),
      attaching: () => undefined,
      drawn: () => code.promise,
      ready: () => code.promise,
      show: () => {},
      close: () => {},
    }) as unknown as ReviewPane,
}));

const on = new Set<string>();

const pane = {
  append: () => {},
  addEventListener: () => {},
  removeEventListener: () => {},
  remove: () => {},
  toggleAttribute: (name: string, isOn: boolean) => {
    if (isOn) {
      on.add(name);
    } else {
      on.delete(name);
    }
  },
  querySelector: () => null,
};

beforeEach(() => {
  on.clear();
  code = Promise.withResolvers();
  vi.stubGlobal('document', { createElement: () => pane });
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('reportError', () => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const file = { path: 'a', status: 'A', first: 0, pages: [1], kind: 'new', label: 'Added' };

const props = {
  version: 0,
  files: [{ ...file, additions: 1, deletions: 0 }],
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

const open = Effect.fn('open')(function* (given: Given) {
  const drawn = yield* Deferred.make<undefined>();
  // SAFETY: as `Body` says.
  const { run } = RenderDiff(given) as unknown as Body;

  const changes = Stream.concat(
    Stream.fromEffectDrain(Deferred.succeed(drawn, undefined)),
    Stream.never,
  );

  const mounted = yield* run(pane, given, changes, () => Effect.void).pipe(
    Effect.provideService(Pages, { read: () => Effect.never, attachFile: () => Effect.never }),
    Effect.forkChild,
  );

  yield* Effect.raceFirst(Deferred.await(drawn), Fiber.join(mounted));

  return mounted;
});

it.effect('a review that opens stays out of sight until its first code is drawn', () =>
  Effect.gen(function* () {
    const mounted = yield* open(props);

    expect(on).toContain('data-opening');
    code.resolve(undefined);
    yield* Effect.promise(() => code.promise.then(() => undefined));
    expect(on).not.toContain('data-opening');
    yield* Fiber.interrupt(mounted);
  }),
);

it.effect('a file beside the diff opens at once', () =>
  Effect.gen(function* () {
    const mounted = yield* open({ ...props, aside: true });

    expect(on).not.toContain('data-opening');
    yield* Fiber.interrupt(mounted);
  }),
);
