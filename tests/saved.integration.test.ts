import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Deferred, Effect, Exit, Fiber, FileSystem, Schema } from 'effect';
import { HtmlScene } from 'effect/ui/html/testing';
import { expect } from 'vitest';

import { createFixture } from '../scripts/fixture.ts';
import { host } from '../src/app/host.ts';
import { ChoiceChanges } from '../src/core/choices/choices.ts';
import type { Lines } from '../src/core/lineRanges.ts';
import type { Comment, Comments } from '../src/core/review.ts';
import { ResizePanel } from '../src/kit/controls/resizer.ts';
import { ActionMenu } from '../src/ui/ActionMenu.ts';
import { ReviewMessage } from '../src/ui/ReviewView/definition.ts';
import { ReadReview, SaveChoices } from '../src/ui/ReviewView/host.ts';
import { ReviewViewNoDeps } from '../src/ui/ReviewView/ReviewView.ts';
import { makeFolders } from './hosts/makeFolders.ts';
import { windowsOf } from './hosts/windowsOf.ts';
import type { ReviewsClient } from './hosts/windowsOf.ts';
import { runGit } from './runGit.ts';

process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

/** The comments on lines, which are all of them in these tests. */
const onLines = (comments: typeof Comments.Type) =>
  comments.shown.filter((comment) => comment.kind === 'lines');

const empty = (one: typeof Comment.Type) => ({ ...one, before: one.text, text: '' });

const saveMarksOf = (client: ReviewsClient, changes: Parameters<ReviewsClient['saveMarks']>[0]) =>
  client.saveMarks(changes);

it.live('keeps a mark made right before the window closes, until the file changes', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    const data = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const started = yield* Deferred.make<undefined>();
    const release = yield* Deferred.make<undefined>();

    // Holds each save of marks until the test lets it go on. Opening a review saves other files too.
    const connect = yield* host(root, { data: data, config: data }).pipe(
      Effect.updateService(FileSystem.FileSystem, (service) => ({
        ...service,
        makeTempDirectoryScoped: (options) =>
          options?.prefix === 'saving-' && options.directory?.endsWith('/viewed') === true
            ? Deferred.succeed(started, undefined).pipe(
                Effect.andThen(Deferred.await(release)),
                Effect.andThen(service.makeTempDirectoryScoped(options)),
              )
            : service.makeTempDirectoryScoped(options),
      })),
    );

    const inWindow = windowsOf(connect);

    const indexOf = yield* inWindow((client) =>
      Effect.gen(function* () {
        const { review } = yield* client.readReview({});
        const index = review.files.findIndex(({ path }) => path === 'long.txt');

        yield* Effect.forkDetach(client.saveMarks({ marks: [{ index, viewed: true }] }));
        yield* Deferred.await(started);

        return index;
      }),
    );

    const readMarks = inWindow((client) =>
      client.readReview({}).pipe(Effect.map(({ marks }) => marks)),
    );

    const reloaded = yield* Effect.forkChild(readMarks);
    yield* Deferred.succeed(release, undefined);

    expect(yield* Fiber.join(reloaded)).toEqual({
      viewed: [indexOf],
      parts: [],
      changed: [],
      queue: [],
      cleared: [],
    });

    yield* files.writeFileString(root + '/long.txt', 'changed');

    expect(yield* readMarks).toEqual({
      viewed: [],
      parts: [],
      changed: [indexOf],
      queue: [{ index: indexOf, off: false }],
      cleared: [],
    });

    yield* inWindow((client) =>
      client
        .readReview({})
        .pipe(Effect.andThen(client.saveMarks({ marks: [{ index: indexOf, viewed: false }] }))),
    );

    expect(yield* readMarks).toEqual({
      viewed: [],
      parts: [],
      changed: [],
      queue: [],
      cleared: [],
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live(
  'keeps the viewed lines of a file at their lines while others are added',
  () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const root = yield* files.makeTempDirectoryScoped();
      const data = yield* files.makeTempDirectoryScoped();
      yield* createFixture(root);
      const inWindow = windowsOf(yield* host(root, { data: data, config: data }));

      const mark = (viewed: boolean, lines: Lines) =>
        inWindow((client) =>
          Effect.gen(function* () {
            const { review } = yield* client.readReview({});
            const index = review.files.findIndex(({ path }) => path === 'long.txt');

            yield* client.saveMarks({ marks: [{ index, viewed, lines }] });

            return index;
          }),
        );

      const readMarks = inWindow((client) =>
        client.readReview({}).pipe(Effect.map(({ marks }) => marks)),
      );

      const index = yield* mark(true, { old: [], new: [[11, 20]] });
      const lines = { old: [], new: [[11, 20]] };

      expect(yield* readMarks).toEqual({
        viewed: [],
        parts: [{ index, lines, left: 1990 }],
        changed: [],
        queue: [],
        cleared: [],
      });

      const text = yield* files.readFileString(root + '/long.txt');
      yield* files.writeFileString(root + '/long.txt', 'never read\n' + text);

      expect(yield* readMarks).toEqual({
        viewed: [],
        parts: [{ index, lines: { old: [], new: [[12, 21]] }, left: 1991 }],
        changed: [index],
        queue: [],
        cleared: [],
      });

      yield* mark(true, { old: [], new: [[1, 2001]] });

      expect(yield* readMarks).toEqual({
        viewed: [index],
        parts: [],
        changed: [],
        queue: [],
        cleared: [],
      });

      yield* mark(false, { old: [], new: [[1, 1]] });

      expect(yield* readMarks).toEqual({
        viewed: [],
        parts: [{ index, lines: { old: [], new: [[2, 2001]] }, left: 1 }],
        changed: [],
        queue: [],
        cleared: [],
      });
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

/** Shows the review as the window of a client does, and saves what its menu hides. */
const openMenu = Effect.fn('openMenu')(function* (client: ReviewsClient) {
  const opened = yield* client.readReview({});
  const chosen = yield* client.readChoices();
  const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

  scene.resolve(ReadReview, ReviewMessage.LoadedReview({ ...opened, ...chosen }));
  scene.expectMount(ResizePanel({}));

  return Effect.fn('hide')(function* (pattern: string) {
    scene.childEmit(ActionMenu, '0', { _tag: 'HidFiles', pattern });
    const sent = Schema.Struct({ changes: ChoiceChanges });
    const { changes } = yield* Schema.decodeUnknownEffect(sent)(scene.pending[0]?.command.args);

    yield* client.saveChoices({ changes });
    scene.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes }));
  });
});

it.live('keeps the files hidden that each of two open windows hides', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const inWindow = windowsOf(yield* host(root, yield* makeFolders));

    const { choices } = yield* inWindow((one) =>
      inWindow((other) =>
        Effect.gen(function* () {
          const hideInOne = yield* openMenu(one);
          const hideInOther = yield* openMenu(other);

          yield* hideInOne('/guide.md');
          yield* hideInOther('/long.txt');

          return yield* one.readChoices();
        }).pipe(Effect.scoped),
      ),
    );

    expect(choices.hide).toBe('/guide.md, /long.txt');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live(
  'keeps comments at their code in both versions, also while files change',
  () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const root = yield* files.makeTempDirectoryScoped();
      const data = yield* files.makeTempDirectoryScoped();
      yield* createFixture(root);
      const inWindow = windowsOf(yield* host(root, { data, config: data }));

      const readComments = inWindow((client) =>
        client
          .readReview({})
          .pipe(
            Effect.map(({ review, comments }) =>
              onLines(comments).map(({ index, ...comment }) =>
                Object.assign(comment, { path: review.files[index]?.path }),
              ),
            ),
          ),
      );

      const added = {
        kind: 'lines' as const,
        id: 'a',
        under: 'new' as const,
        text: 'Why so long?',
      };

      const kept = { kind: 'lines' as const, id: 'b', under: 'old' as const, text: 'Keep this.' };

      yield* inWindow((client) =>
        Effect.gen(function* () {
          const { review, comments } = yield* client.readReview({});
          const indexOf = (name: string) => review.files.findIndex(({ path }) => path === name);

          expect(comments).toEqual({ shown: [] });

          yield* client.saveComments({
            comments: [
              { ...added, index: indexOf('long.txt'), lines: { old: [], new: [[11, 20]] } },
              { ...kept, index: indexOf('README.md'), lines: { old: [[1, 1]], new: [] } },
            ],
          });
        }),
      );

      const text = yield* files.readFileString(root + '/long.txt');
      yield* files.writeFileString(root + '/long.txt', 'never read\n' + text);

      expect(yield* readComments).toEqual([
        { ...added, path: 'long.txt', lines: { old: [], new: [[12, 21]] } },
        { ...kept, path: 'README.md', lines: { old: [[1, 1]], new: [] } },
      ]);

      yield* files.writeFileString(root + '/long.txt', text.replace('Line 15\n', 'Line fifteen\n'));

      const code = Array.from({ length: 10 }, (_, line) => 'Line ' + (line + 11)).join('\n');

      expect((yield* readComments)[0]).toEqual({
        ...added,
        path: 'long.txt',
        lines: { old: [], new: [[11, 20]] },
        was: [code],
      });

      yield* files.remove(root + '/long.txt');

      const gone = { ...added, path: 'long.txt', lines: { old: [], new: [[11, 20]] }, was: [code] };
      const left = inWindow((client) => client.readReview({}));

      expect((yield* left).comments.shown).toContainEqual({ ...gone, index: -1 });

      // This one never read the review while the file was in it.
      const inOtherHost = windowsOf(yield* host(root, { data, config: data }));

      yield* inOtherHost((client) =>
        Effect.gen(function* () {
          const { comments } = yield* client.readReview({});
          const own = comments.shown.filter(({ id }) => id === 'a');

          yield* client.saveComments({ comments: own.map(empty) });

          const { shown, unsaved } = (yield* client.readReview({})).comments;

          expect(shown).toHaveLength(1);
          // Undo needs its place and code.
          expect(unsaved).toEqual([{ ...gone, index: -1 }]);
          yield* client.saveComments({ comments: own });
        }),
      );

      yield* files.writeFileString(root + '/long.txt', text);
      expect(yield* readComments).toHaveLength(2);

      yield* inWindow((client) =>
        Effect.gen(function* () {
          const { review, comments } = yield* client.readReview({});
          const own = onLines(comments).find(({ id }) => id === 'a');
          const deleted = own ?? expect.fail('No comment.');

          yield* client.saveComments({ comments: [empty(deleted)] });
          yield* files.writeFileString(root + '/long.txt', 'never read\n' + text);

          const again = yield* client.readReview({});

          expect(again.comments.unsaved).toMatchObject([
            { id: 'a', index: deleted.index, lines: { old: [], new: [[12, 21]] } },
          ]);

          expect(again.review.files[deleted.index]?.path).toBe(review.files[deleted.index]?.path);
        }),
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live('keeps comments on the review and on files, also while a file is renamed or gone', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    // The reader can only comment on the whole of such a file.
    yield* files.writeFile(root + '/data.bin', new Uint8Array([0, 1, 2]));
    const inWindow = windowsOf(yield* host(root, yield* makeFolders));

    const onReview = { kind: 'review' as const, id: 'r', text: 'Good split.' };
    const onBinary = { kind: 'file' as const, id: 'b', text: 'Leave this out.' };
    const onRenamed = { kind: 'file' as const, id: 'g', text: 'Why this name?' };

    const readComments = inWindow((client) =>
      Effect.map(client.readReview({}), ({ review, comments }) => ({
        ...comments,
        shown: comments.shown.map((comment) => {
          if (comment.kind === 'review') {
            return comment;
          }

          const { index, ...others } = comment;

          return { ...others, at: review.files[index]?.path };
        }),
      })),
    );

    const result = yield* inWindow((client) =>
      Effect.gen(function* () {
        const { review } = yield* client.readReview({});
        const indexOf = (name: string) => review.files.findIndex(({ path }) => path === name);

        return yield* Effect.exit(
          client.saveComments({
            comments: [
              onReview,
              { ...onBinary, index: indexOf('data.bin') },
              { ...onRenamed, index: indexOf('guide.md') },
              { ...onRenamed, id: 'lost', index: 1000 },
            ],
          }),
        );
      }),
    );

    expect(Exit.isFailure(result)).toBe(true);

    expect(yield* readComments).toEqual({
      shown: [onReview, { ...onBinary, at: 'data.bin' }, { ...onRenamed, at: 'guide.md' }],
    });

    yield* files.remove(root + '/data.bin');
    yield* runGit(root, ['mv', 'guide.md', 'help.md']);

    expect(yield* readComments).toEqual({
      shown: [
        onReview,
        { ...onBinary, at: undefined, path: 'data.bin' },
        { ...onRenamed, at: 'help.md' },
      ],
    });

    yield* files.writeFile(root + '/data.bin', new Uint8Array([0, 1, 2]));
    expect((yield* readComments).shown).toContainEqual({ ...onBinary, at: 'data.bin' });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('gives a comment that was deleted by mistake the code it was about', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    const data = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const inWindow = windowsOf(yield* host(root, { data, config: data }));

    const save = (text: string) =>
      inWindow((client) =>
        Effect.gen(function* () {
          const { review } = yield* client.readReview({});
          const index = review.files.findIndex(({ path }) => path === 'long.txt');
          const comment = { kind: 'lines' as const, id: 'a', index, under: 'new' as const, text };

          yield* client.saveComments({
            comments: [{ ...comment, lines: { old: [], new: [[15, 15]] } }],
          });
        }),
      );

    yield* save('Why?');
    const text = yield* files.readFileString(root + '/long.txt');
    yield* files.writeFileString(root + '/long.txt', text.replace('Line 15\n', 'Line fifteen\n'));
    yield* save('');
    yield* save('Why?');

    const { comments } = yield* inWindow((client) => client.readReview({}));

    expect(comments.shown).toMatchObject([{ id: 'a', text: 'Why?', was: ['Line 15'] }]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps comments on some characters, and the exact text once it changes', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const inWindow = windowsOf(yield* host(root, yield* makeFolders));
    const comment = { kind: 'lines' as const, id: 'a', under: 'new' as const, text: 'Why?' };

    yield* inWindow((client) =>
      Effect.gen(function* () {
        const { review } = yield* client.readReview({});
        const index = review.files.findIndex(({ path }) => path === 'long.txt');
        const lines = { old: [], new: [[15, 15] as const, [20, 21] as const] };

        const comments = [{ ...comment, index, lines, characters: [5, 4] as const }];

        yield* client.saveComments({ comments });

        const lost = { ...comment, id: 'lost', index: 1000, lines };

        expect(yield* client.readCommentCode({ comments: [...comments, lost] })).toEqual([
          { id: 'a', code: { old: [], new: [['Line 15'], ['Line 20', 'Line 21']] } },
        ]);
      }),
    );

    const readComments = inWindow((client) =>
      Effect.map(client.readReview({}), ({ comments }) => onLines(comments)),
    );

    const path = root + '/long.txt';
    const text = yield* files.readFileString(path);

    yield* files.writeFileString(path, 'never read\n' + text.replace('Line 15\n', 'The line 15\n'));

    expect(yield* readComments).toMatchObject([
      { lines: { old: [], new: [[16, 16] as const, [21, 22] as const] }, characters: [9, 4] },
    ]);

    yield* files.writeFileString(path, text.replace('Line 15\n', 'Line fifteen\n'));
    const [changed] = yield* readComments;

    expect(changed?.was).toEqual(['15', 'Line 20\nLine']);
    expect(changed).not.toHaveProperty('characters');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

const commentAt = (id: string, index: number, line: number) => {
  const lines = { old: [], new: [[line, line] as const] };

  return { kind: 'lines' as const, id, index, under: 'new' as const, text: 'Why?', lines };
};

it.live('saves the last texts of a window that closes while an earlier save waits', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const started = yield* Deferred.make<undefined>();
    const release = yield* Deferred.make<undefined>();

    // Holds the first save until the window is closed.
    const connect = yield* host(root, yield* makeFolders).pipe(
      Effect.updateService(FileSystem.FileSystem, (service) => ({
        ...service,
        makeTempDirectoryScoped: (options) =>
          options?.prefix === 'saving-' && options.directory?.endsWith('/comments') === true
            ? Deferred.succeed(started, undefined).pipe(
                Effect.andThen(Deferred.await(release)),
                Effect.andThen(service.makeTempDirectoryScoped(options)),
              )
            : service.makeTempDirectoryScoped(options),
      })),
    );

    const inWindow = windowsOf(connect);

    const index = yield* inWindow((client) =>
      Effect.gen(function* () {
        const { review } = yield* client.readReview({});
        const long = review.files.findIndex(({ path }) => path === 'long.txt');
        const first = { ...commentAt('first', long, 15), text: 'W' };
        const latest = { ...first, text: 'Why?', prior: ['W'] };
        const last = [latest, commentAt('second', long, 16)];

        yield* Effect.forkChild(client.saveComments({ comments: [first] }));
        yield* Deferred.await(started);

        yield* Effect.forkChild(client.saveComments({ comments: last }), {
          startImmediately: true,
        });

        return long;
      }),
    );

    yield* Deferred.succeed(release, undefined);
    const { comments } = yield* inWindow((client) => client.readReview({}));

    expect(comments.shown).toEqual([commentAt('first', index, 15), commentAt('second', index, 16)]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('saves the other comments when the lines of one are unknown', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const inWindow = windowsOf(yield* host(root, yield* makeFolders));

    const result = yield* inWindow((client) =>
      Effect.gen(function* () {
        const { review } = yield* client.readReview({});
        const index = review.files.findIndex(({ path }) => path === 'long.txt');

        return yield* Effect.exit(
          client.saveComments({
            comments: [
              commentAt('lost', index, 1_000_000),
              commentAt('gone', 1000, 1),
              commentAt('kept', index, 15),
              { ...commentAt('empty', 1000, 1), text: '' },
            ],
          }),
        );
      }),
    );

    const { comments } = yield* inWindow((client) => client.readReview({}));

    expect(Exit.isFailure(result)).toBe(true);
    expect(comments.shown.map(({ id }) => id)).toEqual(['kept']);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('puts a comment that was deleted by mistake back between the others', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const inWindow = windowsOf(yield* host(root, yield* makeFolders));

    const readOrder = inWindow((client) =>
      Effect.map(client.readReview({}), ({ comments }) => comments.shown.map(({ id }) => id)),
    );

    /** Deletes a comment and brings it back. */
    const restore = (id: string) =>
      inWindow((client) =>
        Effect.gen(function* () {
          const { comments } = yield* client.readReview({});
          const own = comments.shown.filter((comment) => comment.id === id);

          yield* client.saveComments({ comments: own.map(empty) });
          yield* client.saveComments({ comments: own });
        }),
      );

    yield* inWindow((client) =>
      Effect.gen(function* () {
        const { review } = yield* client.readReview({});
        const other = review.files.findIndex(({ path }) => path !== 'long.txt');
        const index = review.files.findIndex(({ path }) => path === 'long.txt');

        // The other file has comments from before and after, so an order by file is another one.
        for (const comment of [
          { kind: 'file' as const, id: 'before', index: other, text: 'Why?' },
          commentAt('a', index, 15),
          commentAt('b', index, 15),
          commentAt('c', index, 15),
          { kind: 'file' as const, id: 'after', index: other, text: 'Why?' },
        ]) {
          yield* client.saveComments({ comments: [comment] });
        }
      }),
    );

    yield* restore('b');
    expect(yield* readOrder).toEqual(['before', 'a', 'b', 'c', 'after']);
    yield* restore('a');
    expect(yield* readOrder).toEqual(['before', 'a', 'b', 'c', 'after']);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps a comment on the first line after an invisible byte order mark', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const inWindow = windowsOf(yield* host(root, yield* makeFolders));
    const git = (args: string[]) => runGit(root, args);
    const text = '\u{FEFF}first\nsecond\n';

    yield* git(['checkout', '-f', 'main']);
    yield* git(['checkout', '-b', 'marked']);
    yield* files.writeFileString(root + '/marked.txt', text);

    yield* inWindow((client) =>
      Effect.gen(function* () {
        const { review } = yield* client.readReview({});
        const index = review.files.findIndex(({ path }) => path === 'marked.txt');

        yield* client.saveComments({ comments: [commentAt('a', index, 1)] });
      }),
    );

    yield* git(['add', 'marked.txt']);
    yield* git(['commit', '-m', 'Add marked']);
    yield* git(['branch', '-f', 'main', 'marked']);
    yield* files.writeFileString(root + '/marked.txt', text + 'third\n');

    const { review, comments } = yield* inWindow((client) => client.readReview({}));

    expect(review.files.map(({ status }) => status)).toContain('M');
    expect(comments.shown).toHaveLength(1);
    expect(comments.shown[0]).not.toHaveProperty('was');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps comments in view when Git lists their file in another way', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const inWindow = windowsOf(yield* host(root, yield* makeFolders));

    const git = (args: string[]) => runGit(root, args);

    const readComments = inWindow((client) =>
      Effect.gen(function* () {
        const { review, comments } = yield* client.readReview({});

        expect(comments.problem).toBeUndefined();

        const placed = onLines(comments).map(({ index, under, lines }) => {
          const { path, status } = review.files[index] ?? {};

          return { index, path, status, lines: lines[under] };
        });

        const onFile = { kind: 'file', id: 'f', text: 'Why?', index: placed[0]?.index };

        expect(comments.shown).toContainEqual(onFile);

        return placed.map(({ path, status, lines }) => ({ path, status, lines }));
      }),
    );

    const rows = Array.from({ length: 60 }, (_, line) => 'row ' + (line + 1) + '\n').join('');

    yield* git(['checkout', '-f', 'main']);
    yield* files.writeFileString(root + '/rows.txt', rows);
    yield* git(['add', 'rows.txt']);
    yield* git(['commit', '-m', 'Add rows']);
    yield* git(['checkout', '-b', 'rows']);
    yield* git(['mv', 'rows.txt', 'moved.txt']);
    yield* files.writeFileString(root + '/moved.txt', rows.replace('row 40\n', 'row forty\n'));

    yield* inWindow((client) =>
      Effect.gen(function* () {
        const { review } = yield* client.readReview({});
        const index = review.files.findIndex(({ path }) => path === 'moved.txt');

        yield* client.saveComments({
          comments: [commentAt('a', index, 30), { kind: 'file', id: 'f', index, text: 'Why?' }],
        });
      }),
    );

    yield* files.writeFileString(root + '/moved.txt', rows);
    expect(yield* readComments).toEqual([{ path: 'moved.txt', status: 'R', lines: [[30, 30]] }]);

    yield* git(['mv', 'moved.txt', 'again.txt']);
    expect(yield* readComments).toEqual([{ path: 'again.txt', status: 'R', lines: [[30, 30]] }]);

    yield* git(['mv', 'again.txt', 'rows.txt']);
    yield* files.writeFileString(root + '/rows.txt', rows.replace('row 50\n', 'row fifty\n'));
    expect(yield* readComments).toEqual([{ path: 'rows.txt', status: 'M', lines: [[30, 30]] }]);

    yield* files.writeFileString(root + '/rows.txt', rows.replace('row 30\n', 'row\0\n'));
    expect(yield* readComments).toEqual([{ path: 'rows.txt', status: 'M', lines: [[1, 1]] }]);

    yield* files.writeFileString(root + '/rows.txt', rows);
    yield* git(['mv', 'rows.txt', 'moved.txt']);
    yield* git(['commit', '-am', 'Move rows']);
    yield* git(['branch', '-f', 'main', 'rows']);
    yield* git(['rm', '--cached', 'moved.txt']);
    expect(yield* readComments).toEqual([{ path: 'moved.txt', status: '?', lines: [[30, 30]] }]);

    yield* files.remove(root + '/moved.txt');
    expect(yield* readComments).toEqual([{ path: 'moved.txt', status: 'D', lines: [[30, 30]] }]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps the order of the files to review, and puts a viewed one that changed first', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    const data = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const inWindow = windowsOf(yield* host(root, { data: data, config: data }));

    const save = (changes: Parameters<typeof saveMarksOf>[1]) =>
      inWindow((client) =>
        client.readReview({}).pipe(Effect.andThen(saveMarksOf(client, changes))),
      );

    const { review } = yield* inWindow((client) => client.readReview({}));
    const long = review.files.findIndex(({ path }) => path === 'long.txt');
    const [one = -1, two = -1] = [...review.files.keys()].filter((index) => index !== long);

    const readQueue = inWindow((client) =>
      client.readReview({}).pipe(Effect.map(({ marks }) => marks.queue)),
    );

    yield* save({
      marks: [],
      places: [one, two, long].map((index) => ({ index, place: 'review' as const })),
    });

    yield* save({ marks: [], places: [{ index: one, place: 'review', off: true }] });

    expect(yield* readQueue).toEqual([
      { index: two, off: false },
      { index: long, off: false },
      { index: one, off: true },
    ]);

    yield* save({
      marks: [{ index: long, viewed: true }],
      places: [{ index: two, place: 'files' }],
    });

    expect(yield* readQueue).toEqual([{ index: one, off: true }]);

    yield* files.writeFileString(root + '/long.txt', 'changed');

    expect(yield* readQueue).toEqual([
      { index: long, off: false },
      { index: one, off: true },
    ]);

    // What is left of it still comes first once the reader has begun.
    yield* files.writeFileString(root + '/long.txt', 'changed\nmore');

    yield* save({
      marks: [{ index: long, viewed: true, lines: { old: [], new: [[1, 1]] } }],
    });

    expect((yield* readQueue)[0]).toEqual({ index: long, off: false });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps a cleared file cleared until it changes, and never one that is viewed', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    const data = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const inWindow = windowsOf(yield* host(root, { data: data, config: data }));

    const save = (changes: Parameters<typeof saveMarksOf>[1]) =>
      inWindow((client) =>
        client.readReview({}).pipe(Effect.andThen(saveMarksOf(client, changes))),
      );

    const read = inWindow((client) => client.readReview({}));
    const { review } = yield* read;
    const long = review.files.findIndex(({ path }) => path === 'long.txt');
    const other = long === 0 ? 1 : 0;
    const places = [long, other].map((index) => ({ index, place: 'cleared' as const }));

    // Another window viewed one of them before this one cleared both.
    yield* save({ marks: [{ index: other, viewed: true }] });
    yield* save({ marks: [], places });

    expect((yield* read).marks).toMatchObject({
      viewed: [other],
      cleared: [{ index: long, changed: false }],
    });

    yield* files.writeFileString(root + '/long.txt', 'changed');

    expect((yield* read).marks).toMatchObject({
      changed: [],
      queue: [],
      cleared: [{ index: long, changed: true }],
    });

    yield* save({ marks: [], places: [{ index: long, place: 'files' }] });

    expect((yield* read).marks.cleared).toEqual([]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps a file attached to a comment for the next window', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    const data = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const inWindow = windowsOf(yield* host(root, { data, config: data }));
    const bytes = new Uint8Array([...new TextEncoder().encode('GIF89a \0 \0'), 0, 255, 128, 10]);

    const { path } = yield* inWindow((client) =>
      client.attachFile({ name: 'one shot.gif', bytes }),
    );

    expect(path.endsWith('/one-shot.gif')).toBe(true);
    expect(Uint8Array.from(yield* files.readFile(path))).toEqual(bytes);

    const address = yield* inWindow((client) => client.readAttachment({ path }));

    expect(address).toBe('data:image/gif;base64,R0lGODlhIAAgAAD/gAo=');

    const refused = yield* inWindow((client) =>
      Effect.flip(client.readAttachment({ path: root + '/long.txt' })),
    );

    expect(refused).toMatchObject({ message: 'Picture unavailable.' });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps a file viewed when the default branch takes over a part of it', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    const data = yield* files.makeTempDirectoryScoped();
    const write = (text: string) => files.writeFileString(root + '/one.txt', text);
    const git = (...args: string[]) => runGit(root, args);

    yield* git('init', '-q', '-b', 'main');
    yield* write('start\n');
    yield* git('add', '.');
    yield* git('commit', '-qm', 'start');
    yield* git('switch', '-qc', 'child');
    yield* write('start\nparent\n');
    yield* git('commit', '-qam', 'parent');
    yield* write('start\nparent\nchild\n');
    yield* git('commit', '-qam', 'child');

    const inWindow = windowsOf(yield* host(root, { data, config: data }));

    yield* inWindow((client) =>
      client
        .readReview({})
        .pipe(Effect.andThen(client.saveMarks({ marks: [{ index: 0, viewed: true }] }))),
    );

    yield* git('branch', '-f', 'main', 'child~1');

    const read = inWindow((client) => client.readReview({}));

    expect((yield* read).marks).toMatchObject({ viewed: [0], changed: [], queue: [] });

    yield* write('start\nparent\n\nchild\n');

    expect((yield* read).marks).toMatchObject({ viewed: [], changed: [0] });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

const chosen = { base: 'parent', parent: 'parent', problem: undefined };
const aside = { base: 'main', parent: 'parent', problem: undefined };

/** A branch with a parent, and a way to pick a base in a new window. */
const prepareBases = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const root = yield* files.makeTempDirectoryScoped();

  yield* createFixture(root);
  yield* runGit(root, ['branch', 'parent']);
  yield* runGit(root, ['commit', '-q', '--allow-empty', '-m', 'Own']);
  yield* files.writeFileString(root + '/own.txt', 'Own');
  yield* runGit(root, ['add', 'own.txt']);
  yield* runGit(root, ['commit', '-qm', 'Own file']);
  const folders = yield* makeFolders;
  const repository = yield* files.realPath(root + '/.git');

  /** Each window is of a new host, as after a restart. */
  const read = Effect.fnUntraced(function* (name?: string | null, branch?: string) {
    const picked = { repository, branch: branch ?? 'feature', name: name ?? null };
    const asked = name === undefined ? {} : { base: picked };
    const connect = yield* host(root, folders);

    return yield* windowsOf(connect)((client) =>
      Effect.gen(function* () {
        const { review, marks } = yield* client.readReview(asked);
        const { parent } = yield* client.findBases();

        return { base: review.base, parent: parent?.name, problem: marks.problem };
      }),
    );
  });

  return { root, read };
});

it.live('remembers the branch that was chosen to compare with, also after it is deleted', () =>
  Effect.gen(function* () {
    const { root, read } = yield* prepareBases;

    expect(yield* read()).toMatchObject({ base: 'main' });
    expect(yield* read('parent')).toEqual(chosen);
    yield* runGit(root, ['branch', '-qD', 'parent']);
    expect(yield* read()).toEqual(chosen);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('stays with the chosen branch when another pick gives nothing to compare with', () =>
  Effect.gen(function* () {
    const { root, read } = yield* prepareBases;

    yield* read('parent');
    // Compared with itself, the branch would hide all its own commits.
    expect(yield* read('feature')).toEqual(chosen);

    yield* runGit(root, ['branch', 'stale', 'main']);
    expect(yield* read('stale')).toEqual(chosen);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('ignores a pick for a branch that is not checked out any more', () =>
  Effect.gen(function* () {
    const { read } = yield* prepareBases;

    yield* read('parent');
    expect(yield* read(null, 'other')).toEqual(chosen);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('puts the chosen branch aside, and can take it again after it is deleted', () =>
  Effect.gen(function* () {
    const { root, read } = yield* prepareBases;

    yield* read('parent');
    yield* runGit(root, ['branch', '-qD', 'parent']);
    expect(yield* read(null)).toEqual(aside);
    expect(yield* read()).toEqual(aside);
    expect(yield* read('parent')).toEqual(chosen);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('forgets the chosen branch once the default branch has all its commits', () =>
  Effect.gen(function* () {
    const { root, read } = yield* prepareBases;
    const forgotten = { base: 'main', parent: undefined, problem: undefined };

    yield* read('parent');
    yield* runGit(root, ['branch', '-qD', 'parent']);
    yield* runGit(root, ['branch', '-qf', 'main', 'HEAD']);
    expect(yield* read()).toEqual(forgotten);

    yield* runGit(root, ['branch', '-qf', 'main', 'HEAD~3']);
    expect(yield* read()).toEqual(forgotten);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
