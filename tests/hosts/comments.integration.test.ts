import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, Exit, FileSystem } from 'effect';
import { expect } from 'vitest';

import { createFixture } from '../../scripts/fixture.ts';
import { host } from '../../src/app/host.ts';
import { makeFolders } from './makeFolders.ts';
import { windowsOf } from './windowsOf.ts';

process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

it.live.each(['one host', 'two hosts'])('keeps edits from two windows on %s', (where) =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const folders = yield* makeFolders;
    const first = windowsOf(yield* host(root, folders));
    const second = where === 'one host' ? first : windowsOf(yield* host(root, folders));
    const original = { kind: 'review' as const, id: 'a', text: 'Old' };

    yield* first((a) =>
      second((b) =>
        Effect.gen(function* () {
          yield* a.readReview({});
          yield* a.saveComments({ comments: [original] });
          yield* b.readReview({});
          const edit = (text: string) => ({ ...original, before: 'Old', split: 'second', text });
          yield* a.saveComments({ comments: [edit('First')] });
          yield* b.saveComments({ comments: [edit('S')] });
          yield* b.saveComments({ comments: [{ ...edit('Second'), prior: ['S'] }] });
          const { comments } = yield* a.readReview({});
          expect(comments.shown.map(({ text }) => text)).toEqual(['First', 'Second']);
          yield* b.saveComments({ comments: [{ ...edit('Second!'), prior: ['Second'] }] });

          yield* a.saveComments({
            comments: [
              {
                kind: 'review',
                id: comments.shown[1]?.id ?? expect.fail('Missing second comment'),
                before: 'Second',
                text: '',
              },
            ],
          });

          expect((yield* a.readReview({})).comments.shown.map(({ text }) => text)).toEqual([
            'First',
            'Second!',
          ]);
        }),
      ),
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live.each(['undo', 'restart'])('keeps the other text after %s', (action) =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const folders = yield* makeFolders;
    const first = windowsOf(yield* host(root, folders));
    const second = windowsOf(yield* host(root, folders));
    const original = { kind: 'review' as const, id: 'x', text: 'First' };
    const edit = { ...original, before: 'Old', text: 'Mine', split: 'y' };

    yield* first((client) =>
      Effect.gen(function* () {
        yield* client.readReview({});
        yield* client.saveComments({ comments: [original] });

        if (action === 'undo') {
          yield* client.saveComments({ comments: [{ ...original, text: 'Restored' }] });

          expect((yield* client.readReview({})).comments.shown.map((one) => one.text)).toEqual([
            'First',
            'Restored',
          ]);
        } else {
          yield* client.readReview({});
          yield* client.saveComments({ comments: [edit] });
        }
      }),
    );

    if (action === 'restart') {
      yield* second((client) =>
        Effect.gen(function* () {
          yield* client.readReview({});
          const next = { ...edit, prior: ['Mine', 'Missed'], text: 'Mine!' };
          yield* client.saveComments({ comments: [next] });

          expect((yield* client.readReview({})).comments.shown.map((one) => one.text)).toEqual([
            'First',
            'Mine!',
          ]);
        }),
      );
    }
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('uses the saved target when a split comment has left the diff', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const folders = yield* makeFolders;
    const first = windowsOf(yield* host(root, folders));
    const lines = { old: [], new: [[2, 2]] } as const;

    yield* first((client) =>
      Effect.gen(function* () {
        const { review } = yield* client.readReview({});
        const index = review.files.findIndex(({ path }) => path === 'long.txt');

        const original = {
          kind: 'lines' as const,
          id: 'a',
          index,
          lines,
          under: 'new' as const,
          text: 'First',
        };

        const split = { ...original, before: 'Old', split: 'b', text: 'Second' };

        yield* client.saveComments({ comments: [original] });
        yield* client.saveComments({ comments: [split] });
        yield* client.saveComments({ comments: [{ ...original, before: 'First', text: '' }] });
      }),
    );

    yield* files.remove(root + '/long.txt');
    const second = windowsOf(yield* host(root, folders));

    yield* second((client) =>
      Effect.gen(function* () {
        const { comments } = yield* client.readReview({});
        const target = comments.shown[0] ?? expect.fail('Missing split comment');
        expect(target).toMatchObject({ id: 'b', index: -1, text: 'Second' });

        const edit = {
          ...target,
          id: 'a',
          target: target.id,
          before: target.text,
          text: 'Second!',
        };

        const result = yield* Effect.exit(client.saveComments({ comments: [edit] }));

        expect((yield* client.readReview({})).comments.shown).toEqual([
          { ...target, text: 'Second!' },
        ]);

        expect(Exit.isSuccess(result)).toBe(true);
      }),
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
