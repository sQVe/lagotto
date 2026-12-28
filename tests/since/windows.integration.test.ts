import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem, Schedule } from 'effect';
import { expect } from 'vitest';

import { host } from '../../src/app/host.ts';
import { everyLine, removeLines } from '../../src/core/lineRanges.ts';
import { noFile } from '../../src/core/review.ts';
import type { Comment } from '../../src/core/review.ts';
import { makeFolders } from '../hosts/makeFolders.ts';
import { windowsOf } from '../hosts/windowsOf.ts';
import type { ReviewsClient } from '../hosts/windowsOf.ts';
import { runGit } from '../runGit.ts';

process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

const lines = Array.from({ length: 60 }, (_, index) => 'line ' + (index + 1));

const edited = (changes: Record<number, string>) =>
  lines.map((line, index) => changes[index + 1] ?? line).join('\n') + '\n';

const withoutLines = (...gone: number[]) =>
  lines.filter((_, index) => !gone.includes(index + 1)).join('\n') + '\n';

const start = Effect.fn('start')(function* () {
  const files = yield* FileSystem.FileSystem;
  const root = yield* files.makeTempDirectoryScoped();
  const folders = yield* makeFolders;
  const write = (name: string, text: string) => files.writeFileString(root + '/' + name, text);

  yield* runGit(root, ['init', '-q', '-b', 'main']);
  yield* write('code.ts', edited({}));
  yield* write('other.ts', edited({}));
  yield* write('kept.ts', edited({}));
  yield* runGit(root, ['add', '.']);
  yield* runGit(root, ['commit', '-qm', 'Base']);
  yield* runGit(root, ['switch', '-qc', 'feature']);
  yield* write('code.ts', edited({ 5: 'five', 30: 'thirty' }));
  yield* write('other.ts', edited({ 10: 'ten' }));

  const inWindow = windowsOf(yield* host(root, folders));

  return { files, root, folders, write, inWindow };
});

const comment = { kind: 'lines', id: 'a', index: 0, text: 'Why?', under: 'new' } as const;

/** Copies some comments, as the last thing that a window does. */
const copy = (text: string) => (client: ReviewsClient) =>
  Effect.andThen(client.readReview({}), client.noteCopy({ comments: [{ id: 'a', text }] }));

/** Comments on a line, and copies that. */
const ask = (id: string, path: string, line: number) => (client: ReviewsClient) =>
  Effect.gen(function* () {
    const { review } = yield* client.readReview({});
    const index = review.files.findIndex((file) => file.path === path);
    const asked = { old: [], new: [[line, line]] } as const;
    const comments = [{ ...comment, id, index, lines: asked }];

    yield* client.saveComments({ comments });
    yield* client.noteCopy({ comments });
  });

/** Loads the changes and shows only those since an earlier load, in a second window. */
const compare = <A, E, B, F>(
  inWindow: ReturnType<typeof windowsOf>,
  use: (
    shown: Effect.Success<ReturnType<ReviewsClient['showLoaded']>>,
    clients: { readonly since: ReviewsClient; readonly whole: ReviewsClient },
  ) => Effect.Effect<A, E>,
  before: (
    whole: Effect.Success<ReturnType<ReviewsClient['readReview']>>,
    client: ReviewsClient,
  ) => Effect.Effect<B, F>,
) =>
  inWindow((whole) =>
    Effect.gen(function* () {
      const loaded = yield* whole.readReview({});

      yield* before(loaded, whole);

      return yield* inWindow((since) =>
        Effect.flatMap(since.showLoaded({ id: loaded.review.id, view: 'since' }), (shown) =>
          use(shown, { since, whole }),
        ),
      );
    }),
  );

const nothing = () => Effect.void;

it.live(
  'compares with what was on screen at the last copy of other comments',
  () =>
    Effect.gen(function* () {
      const { root, folders, write, inWindow } = yield* start();

      const load = inWindow((client) => Effect.andThen(client.readReview({}), client.findSince()));

      expect(yield* load).toBeNull();
      yield* inWindow(copy('Why?'));

      yield* write('code.ts', edited({ 5: 'five', 30: 'thirty', 50: 'fifty' }));

      const first = yield* load;

      yield* write('other.ts', edited({ 10: 'ten', 40: 'forty' }));
      yield* inWindow(copy('Why?'));

      const second = yield* load;

      expect(first?.edits).toBe(1);
      expect(second).toMatchObject({ opened: first?.opened, isCopied: true, edits: 2 });

      yield* inWindow(copy('Why not?'));
      // Copying changes nothing on screen.
      expect(yield* load).toEqual(second);
      yield* write('kept.ts', edited({ 1: 'one' }));

      // Another host knows it all, as after a restart.
      const again = windowsOf(yield* host(root, folders));

      const third = yield* again((client) =>
        Effect.andThen(client.readReview({}), client.findSince()),
      );

      expect(third?.edits).toBe(1);
      expect(third?.opened).toBeGreaterThan(first?.opened ?? Infinity);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'counts the lines of each file with edits as the comparison does',
  () =>
    Effect.gen(function* () {
      const { write, inWindow } = yield* start();

      yield* inWindow((client) => client.readReview({}));
      yield* write('code.ts', edited({ 5: 'five', 30: '  thirty', 50: 'fifty' }));
      yield* write('kept.ts', edited({ 1: '  line 1' }));
      yield* write('new.ts', 'one\ntwo\n');

      yield* compare(
        inWindow,
        ({ review }, { whole }) =>
          Effect.gen(function* () {
            const found = yield* whole.findSince();

            const counts = review.files.map((file) => ({
              path: file.path,
              status: file.status,
              group: file.group,
              additions: file.additions,
              deletions: file.deletions,
              ...(file.quiet && {
                quiet: { additions: file.quiet.additions, deletions: file.quiet.deletions },
              }),
            }));

            expect(found).toMatchObject({ isCopied: false, edits: 4 });
            expect(found?.files).toMatchObject(counts);
            // The branch had changed the first one before.
            expect(found?.files.map(({ isAll }) => isAll)).toEqual([false, true, true]);
            expect(counts.map(({ path }) => path)).toEqual(['code.ts', 'kept.ts', 'new.ts']);

            expect(counts.map(({ quiet }) => quiet)).toEqual([
              { additions: 1, deletions: 1 },
              { additions: 0, deletions: 0 },
              undefined,
            ]);
          }),
        nothing,
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'knows a diff again after a load that brings nothing',
  () =>
    Effect.gen(function* () {
      const { write, inWindow } = yield* start();

      const versions = Effect.fn('versions')(function* () {
        const found: Record<string, string | undefined> = {};

        yield* compare(
          inWindow,
          ({ review }) =>
            Effect.sync(() => {
              for (const { path, version } of review.files) {
                found[path] = version;
              }
            }),
          nothing,
        );

        return found;
      });

      yield* inWindow(ask('a', 'other.ts', 30));
      yield* write('code.ts', edited({ 5: 'five', 30: 'thirty', 50: 'fifty' }));

      const first = yield* versions();
      const again = yield* versions();

      expect(Object.keys(first)).toEqual(['code.ts', 'other.ts']);
      expect(Object.values(first)).not.toContain(undefined);
      expect(again).toEqual(first);

      yield* write('code.ts', edited({ 5: 'five', 30: 'thirty', 50: 'other' }));

      const later = yield* versions();

      expect(later['code.ts']).not.toBe(first['code.ts']);
      expect(later['other.ts']).toBe(first['other.ts']);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live('lets only the reader see the code that it keeps', () =>
  Effect.gen(function* () {
    const { files, folders, inWindow } = yield* start();

    // The answer comes once the load is saved.
    yield* inWindow((client) => Effect.andThen(client.readReview({}), client.findSince()));

    const loads = folders.data + '/loads/';
    const patches = (yield* files.readDirectory(loads)).filter((name) => !name.includes('.'));

    expect(patches).toHaveLength(1);

    for (const name of patches) {
      const { mode } = yield* files.stat(loads + name);

      expect(mode & 0o077).toBe(0);
    }
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live(
  'compares another worktree with what was loaded there before',
  () =>
    Effect.gen(function* () {
      const { files, root, inWindow } = yield* start();
      const outside = yield* files.realPath(yield* files.makeTempDirectoryScoped());
      const folder = outside + '/topic';

      yield* runGit(root, ['worktree', 'add', '-qb', 'topic', folder]);
      yield* inWindow((client) => client.readReview({}));

      // The answer comes once the load is saved.
      yield* inWindow((client) =>
        Effect.andThen(client.readReview({ folder }), client.findSince()),
      );

      yield* files.writeFileString(folder + '/later.txt', 'Later.\n');

      const { edits, shown } = yield* inWindow((client) =>
        Effect.gen(function* () {
          const { review } = yield* client.readReview({ folder });
          const found = yield* client.findSince();
          const since = { id: review.id, view: 'since' } as const;
          const other = yield* inWindow((second) => second.showLoaded(since));

          return { edits: found?.edits, shown: other.review };
        }),
      );

      expect(edits).toBe(1);
      expect(shown).toMatchObject({ folder, files: [{ path: 'later.txt' }] });
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'keeps the edits apart for each branch to compare with',
  () =>
    Effect.gen(function* () {
      const { files, root, write, inWindow } = yield* start();
      const repository = yield* files.realPath(root + '/.git');

      const load = (name?: string | null) =>
        inWindow((client) => {
          const asked = name === undefined ? {} : { base: { repository, branch: 'feature', name } };

          return Effect.andThen(client.readReview(asked), client.findSince());
        });

      yield* runGit(root, ['commit', '-qam', 'Parent']);
      yield* runGit(root, ['branch', 'parent']);
      yield* write('other.ts', edited({ 10: 'child' }));
      yield* runGit(root, ['commit', '-qam', 'Child']);
      yield* load();
      yield* write('kept.ts', edited({ 1: 'one' }));

      const usual = yield* load();

      expect(usual?.edits).toBe(1);
      // Another branch is no edit, and is compared with for the first time.
      expect(yield* load('parent')).toBeNull();
      yield* write('kept.ts', edited({ 1: 'one', 20: 'twenty' }));
      expect(yield* load()).toMatchObject({ edits: 1 });
      yield* write('kept.ts', edited({ 1: 'one' }));
      expect(yield* load(null)).toEqual(usual);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'keeps the marks of both views together',
  () =>
    Effect.gen(function* () {
      const { write, inWindow } = yield* start();

      yield* inWindow(copy('Why?'));
      // Line 5 is back to that of the base, which only the comparison shows as a change.
      yield* write('code.ts', edited({ 30: 'thirty', 50: 'fifty' }));

      yield* compare(
        inWindow,
        ({ review, marks }, { since, whole }) =>
          Effect.gen(function* () {
            expect(review.files.map(({ path }) => path)).toEqual(['code.ts']);
            expect(marks.viewed).toEqual([]);

            const show = whole.showLoaded({ id: review.id, view: 'since' });
            const showWhole = whole.showLoaded({ id: review.id, view: 'whole' });

            yield* since.saveMarks({
              marks: [{ index: 0, viewed: true, lines: { old: [[5, 5]], new: [[5, 5]] } }],
            });

            expect((yield* show).marks.parts).toEqual([
              { index: 0, lines: { old: [[5, 5]], new: [[5, 5]] }, left: 2 },
            ]);

            yield* since.saveMarks({ marks: [{ index: 0, viewed: true }] });
            expect((yield* show).marks).toMatchObject({ viewed: [0], parts: [] });

            // Line 30 was not on screen, so nobody viewed it.
            expect((yield* showWhole).marks).toMatchObject({
              viewed: [],
              parts: [{ index: 0, lines: { old: [[50, 50]], new: [[50, 50]] }, left: 2 }],
            });

            yield* since.saveMarks({ marks: [{ index: 0, viewed: false }] });
            expect((yield* showWhole).marks).toMatchObject({ viewed: [], parts: [] });
          }),
        nothing,
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'does not count an edit as viewed that only the comparison shows',
  () =>
    Effect.gen(function* () {
      const { write, inWindow } = yield* start();

      yield* inWindow(copy('Why?'));
      // Line 5 is as it was in the base, so the whole review says nothing about it.
      yield* write('code.ts', edited({ 30: 'other' }));

      yield* compare(
        inWindow,
        ({ marks }) =>
          Effect.sync(() => {
            const seen = { old: [[30, 30]], new: [[30, 30]] };

            expect(marks).toMatchObject({
              viewed: [],
              parts: [{ index: 0, lines: seen, left: 2 }],
            });
          }),
        ({ review }, client) =>
          Effect.gen(function* () {
            const index = review.files.findIndex(({ path }) => path === 'code.ts');

            yield* client.saveMarks({ marks: [{ index, viewed: true }] });
          }),
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'keeps comments on old lines at those lines, without saying that they changed',
  () =>
    Effect.gen(function* () {
      const { write, inWindow } = yield* start();

      yield* write('code.ts', withoutLines(5));
      yield* write('kept.ts', withoutLines(10, 11, 12));

      yield* inWindow((client) =>
        Effect.gen(function* () {
          const { review } = yield* client.readReview({});
          const find = (name: string) => review.files.findIndex(({ path }) => path === name);

          const on = (id: string, name: string, line: number) =>
            ({
              ...comment,
              id,
              index: find(name),
              under: 'old',
              lines: { old: [[line, line]], new: [] },
            }) as const;

          const asked = [
            on('same', 'code.ts', 28),
            on('back', 'code.ts', 5),
            on('file', 'kept.ts', 11),
          ];

          yield* client.saveComments({ comments: asked });
          yield* client.noteCopy({ comments: asked });
        }),
      );

      yield* write('code.ts', edited({ 15: 'agent' }));
      // The whole review lacks the file, because it is as it was in the base.
      yield* write('kept.ts', edited({}));

      yield* compare(
        inWindow,
        ({ review, comments }) =>
          Effect.sync(() => {
            const places = comments.shown.map((one) => {
              const file = one.kind === 'review' ? undefined : review.files[one.index]?.path;

              return one.kind === 'lines' ? [one.id, file, one.lines.new, one.was] : [];
            });

            expect(places).toEqual([
              ['same', 'code.ts', [[28, 28]], undefined],
              ['back', 'code.ts', [[5, 5]], undefined],
              ['file', 'kept.ts', [[11, 11]], undefined],
            ]);
          }),
        nothing,
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'keeps the start when moved files and links are committed',
  () =>
    Effect.gen(function* () {
      const { files, root, inWindow } = yield* start();
      const load = inWindow((client) => Effect.andThen(client.readReview({}), client.findSince()));

      yield* load;
      yield* files.rename(root + '/kept.ts', root + '/moved.ts');
      yield* files.symlink('code.ts', root + '/link');

      const before = yield* load;

      yield* runGit(root, ['add', '.']);
      yield* runGit(root, ['commit', '-qm', 'Work']);

      expect(before?.edits).toBe(2);
      expect(yield* load).toEqual(before);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'shows every comment at its lines, also where nothing was edited',
  () =>
    Effect.gen(function* () {
      const { files, root, write, inWindow } = yield* start();

      yield* write('new.ts', 'gone soon\n');

      const written: (typeof Comment.Type)[] = [
        { ...comment, id: 'edited', lines: { old: [], new: [[50, 50]] } },
        { ...comment, id: 'both', lines: { old: [[30, 30]], new: [[30, 30]] } },
        { ...comment, id: 'old', lines: { old: [[5, 5]], new: [] }, under: 'old' },
        { ...comment, id: 'other', index: 1, lines: { old: [], new: [[10, 10]] } },
        { kind: 'file', id: 'file', index: 1, text: 'All of it' },
        { kind: 'review', id: 'review', text: 'Nice' },
        { ...comment, id: 'dropped', lines: { old: [], new: [[56, 56]] } },
      ];

      yield* inWindow((client) =>
        Effect.gen(function* () {
          const { review } = yield* client.readReview({});
          const names = ['code.ts', 'other.ts'];
          const places = names.map((name) => review.files.findIndex(({ path }) => path === name));
          const gone = review.files.findIndex(({ path }) => path === 'new.ts');

          yield* client.saveComments({
            comments: [
              ...written.map((one) =>
                one.kind === 'review' ? one : { ...one, index: places[one.index] ?? noFile },
              ),
              { ...comment, id: 'gone', index: gone, lines: { old: [], new: [[1, 1]] } },
            ],
          });

          yield* client.noteCopy({ comments: written });
        }),
      );

      const next = edited({ 5: 'five', 30: 'thirty', 50: 'fifty' });

      yield* write('code.ts', next.replace('line 55\nline 56\nline 57\n', ''));
      yield* files.remove(root + '/new.ts');

      yield* compare(
        inWindow,
        ({ review, comments }, { since, whole }) =>
          Effect.gen(function* () {
            const paths = review.files.map(({ path }) => path);
            const [code, other] = [paths.indexOf('code.ts'), paths.indexOf('other.ts')];
            const shown = new Map(comments.shown.map((one) => [one.id, one]));

            expect(paths.toSorted()).toEqual(['code.ts', 'new.ts', 'other.ts']);

            expect(shown.get('edited')).toMatchObject({
              index: code,
              lines: { old: [], new: [[50, 50]] },
            });

            expect(shown.get('both')).toEqual({
              kind: 'lines',
              id: 'both',
              index: code,
              text: 'Why?',
              lines: { old: [], new: [[30, 30]] },
              under: 'new',
            });

            expect(shown.get('old')).toMatchObject({
              index: code,
              lines: { old: [], new: [[4, 4]] },
              under: 'new',
              was: ['line 5'],
            });

            // It stays at the line that the reader wrote it on.
            expect(shown.get('dropped')).toEqual({
              kind: 'lines',
              id: 'dropped',
              index: code,
              text: 'Why?',
              lines: { old: [[56, 56]], new: [] },
              under: 'old',
            });

            expect(shown.get('other')).toMatchObject({ index: other });
            expect(shown.get('file')).toMatchObject({ index: other });
            expect(shown.get('review')).toEqual({ kind: 'review', id: 'review', text: 'Nice' });

            const stops = review.files[code]?.stops?.map(([, line]) => line);

            expect(stops).toEqual([4, 30, 50, 55]);
            expect(review.files[other]?.additions).toBe(0);

            // A comment written here is there in the whole review too.
            yield* since.saveComments({
              comments: [
                { ...comment, id: 'new', index: code, lines: { old: [], new: [[50, 50]] } },
                {
                  ...comment,
                  id: 'other',
                  index: other,
                  before: comment.text,
                  text: '',
                  lines: { old: [], new: [] },
                },
              ],
            });

            const all = yield* whole.showLoaded({ id: review.id, view: 'whole' });
            const known = all.comments.shown.map(({ id }) => id);

            expect(known).toContain('new');
            expect(known).not.toContain('other');
          }),
        nothing,
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'shows a request that was passed over, also when its file is viewed',
  () =>
    Effect.gen(function* () {
      const { write, inWindow } = yield* start();

      yield* inWindow((client) =>
        Effect.gen(function* () {
          const { review } = yield* client.readReview({});
          const index = review.files.findIndex(({ path }) => path === 'other.ts');

          const asked = [
            { ...comment, id: 'ten', index, lines: { old: [], new: [[10, 10]] } },
            { ...comment, id: 'far', index, lines: { old: [], new: [[50, 51]] } },
          ] as const;

          yield* client.saveComments({ comments: asked });
          yield* client.saveMarks({ marks: [{ index, viewed: true }] });
          yield* client.noteCopy({ comments: asked });
        }),
      );

      yield* write('code.ts', edited({ 5: 'five', 30: 'thirty', 50: 'fifty' }));

      yield* compare(
        inWindow,
        ({ review, marks }, { since, whole }) =>
          Effect.gen(function* () {
            const index = review.files.findIndex(({ path }) => path === 'other.ts');
            const show = whole.showLoaded({ id: review.id, view: 'since' });
            const first = { old: [], new: [[10, 10]] } as const;

            expect(review.files[index]?.commented).toEqual([
              [10, 10],
              [50, 51],
            ]);

            expect(marks.viewed).toEqual([]);

            yield* since.saveMarks({ marks: [{ index, viewed: true, lines: first }] });
            expect((yield* show).marks.parts).toEqual([{ index, lines: first, left: 2 }]);

            yield* since.saveMarks({
              marks: [{ index, viewed: true, lines: { old: [], new: [[50, 51]] } }],
            });

            expect((yield* show).marks).toMatchObject({ viewed: [index], parts: [] });

            const { marks: all } = yield* whole.showLoaded({ id: review.id, view: 'whole' });

            expect(all.viewed).toHaveLength(1);
          }),
        nothing,
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'keeps what was loaded for as long as a window shows it',
  () =>
    Effect.gen(function* () {
      const { inWindow, write } = yield* start();
      const { review } = yield* inWindow((client) => client.readReview({}));
      const gone = inWindow((client) => client.showLoaded({ id: review.id, view: 'whole' }));

      // The host hears a little later that a window closed.
      const error = yield* Effect.flip(gone).pipe(
        Effect.retry({ times: 100, schedule: Schedule.spaced('20 millis') }),
      );

      expect(error).toMatchObject({ message: 'Reload the review.' });

      yield* write('code.ts', edited({ 5: 'five' }));

      yield* inWindow((other) =>
        Effect.gen(function* () {
          const { review: shown } = yield* inWindow((client) =>
            Effect.flatMap(client.readReview({}), (opened) =>
              other.showLoaded({ id: opened.review.id, view: 'since' }),
            ),
          );

          // The window that loaded it is closed.
          expect(shown.since).toBeGreaterThan(0);
          expect(yield* other.readPage({ index: 0 })).toContain('+line 30');
          expect((yield* other.findChanges())?.files).toEqual([]);
        }),
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'says so when the changes cannot be kept',
  () =>
    Effect.gen(function* () {
      const { files, folders, inWindow } = yield* start();

      yield* files.makeDirectory(folders.data, { recursive: true });
      yield* files.writeFileString(folders.data + '/loads', 'in the way');

      yield* inWindow((client) =>
        Effect.gen(function* () {
          const { review } = yield* client.readReview({});
          const error = yield* Effect.flip(client.findSince());

          expect(review.files).toHaveLength(2);
          expect(error.message).toContain('the next load cannot say what is new');
        }),
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'keeps a comment at a line that only the comparison shows',
  () =>
    Effect.gen(function* () {
      const { files, root, write, inWindow } = yield* start();

      yield* write('new.ts', 'mine\n');

      yield* inWindow((client) =>
        Effect.gen(function* () {
          const { review } = yield* client.readReview({});
          const indexOf = (name: string) => review.files.findIndex(({ path }) => path === name);

          const asked = [
            {
              ...comment,
              id: 'reverted',
              index: indexOf('other.ts'),
              lines: { old: [], new: [[10, 10]] },
            },
            {
              ...comment,
              id: 'removed',
              index: indexOf('new.ts'),
              lines: { old: [], new: [[1, 1]] },
            },
            {
              ...comment,
              id: 'changed',
              index: indexOf('code.ts'),
              lines: { old: [[30, 30]], new: [[30, 30]] },
            },
          ] as const;

          yield* client.saveComments({ comments: asked });
          yield* client.noteCopy({ comments: asked });
        }),
      );

      // The whole review has neither file now.
      yield* write('other.ts', edited({}));
      yield* files.remove(root + '/new.ts');
      const without = edited({ 5: '5', 30: 'thirty' }).replace('thirty\n', '');

      yield* write('code.ts', without);

      yield* compare(
        inWindow,
        ({ review, comments }, { since, whole }) =>
          Effect.gen(function* () {
            const indexOf = (name: string) => review.files.findIndex(({ path }) => path === name);
            const shown = new Map(comments.shown.map((one) => [one.id, one]));

            expect(shown.get('reverted')).toMatchObject({
              index: indexOf('other.ts'),
              lines: { old: [], new: [[10, 10]] },
              was: ['ten'],
            });

            expect(shown.get('removed')).toMatchObject({
              index: indexOf('new.ts'),
              lines: { old: [[1, 1]], new: [] },
            });

            expect(shown.get('changed')).toEqual({
              ...comment,
              id: 'changed',
              index: indexOf('code.ts'),
              lines: { old: [[30, 30]], new: [] },
              under: 'old',
            });

            const red = { old: [[5, 5]], new: [] } as const;
            const both = { old: [[5, 5]], new: [[5, 5]] } as const;

            yield* since.saveComments({
              comments: [
                { ...comment, id: 'red', index: indexOf('code.ts'), lines: red, under: 'old' },
                { ...comment, id: 'both', index: indexOf('code.ts'), lines: both },
              ],
            });

            const again = yield* whole.showLoaded({ id: review.id, view: 'since' });

            expect(again.comments.shown.find(({ id }) => id === 'both')).toEqual({
              ...comment,
              id: 'both',
              index: indexOf('code.ts'),
              lines: both,
            });

            expect(again.comments.shown.find(({ id }) => id === 'red')).toEqual({
              kind: 'lines',
              id: 'red',
              text: 'Why?',
              index: indexOf('code.ts'),
              lines: red,
              under: 'old',
            });
          }),
        nothing,
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'keeps a comment in a file that was deleted since, or that nobody changes any more',
  () =>
    Effect.gen(function* () {
      const { files, root, write, inWindow } = yield* start();

      yield* inWindow(ask('deleted', 'code.ts', 5));
      yield* inWindow(ask('restored', 'other.ts', 10));
      yield* write('other.ts', edited({}));

      yield* compare(
        inWindow,
        ({ review }, { since }) =>
          Effect.gen(function* () {
            const index = review.files.findIndex(({ path }) => path === 'other.ts');
            const red = { old: [[10, 10]], new: [] } as const;
            const comments = [{ ...comment, id: 'red', index, lines: red, under: 'old' }] as const;

            yield* since.saveComments({ comments });
            yield* since.noteCopy({ comments });
          }),
        nothing,
      );

      yield* files.remove(root + '/code.ts');

      yield* compare(
        inWindow,
        ({ review, comments }, { since }) =>
          Effect.gen(function* () {
            const indexOf = (name: string) => review.files.findIndex(({ path }) => path === name);
            const shown = new Map(comments.shown.map((one) => [one.id, one]));

            expect(shown.get('deleted')).toMatchObject({
              index: indexOf('code.ts'),
              lines: { old: [[5, 5]], new: [] },
              under: 'old',
            });

            expect(indexOf('other.ts')).toBeGreaterThanOrEqual(0);

            const putBack = {
              index: indexOf('other.ts'),
              lines: { old: [], new: [[10, 10]] },
              was: ['ten'],
            };

            expect(shown.get('restored')).toMatchObject(putBack);
            expect(shown.get('red')).toMatchObject(putBack);

            const { first } = review.files[indexOf('other.ts')] ?? { first: -1 };

            expect(yield* since.readPage({ index: first })).toContain(' line 10\n');
          }),
        nothing,
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'goes back to the worktree that was opened last, not to the one that was compared last',
  () =>
    Effect.gen(function* () {
      const { root, write, inWindow } = yield* start();
      const folder = root + '/.topic';

      yield* runGit(root, ['worktree', 'add', '-qb', 'topic', folder]);
      yield* inWindow(copy('Why?'));
      yield* write('code.ts', edited({ 5: 'five', 30: 'thirty', 50: 'fifty' }));

      yield* compare(
        inWindow,
        () =>
          Effect.gen(function* () {
            const { review } = yield* inWindow((client) => client.readReview({}));

            expect(review.branch).toBe('topic');
          }),
        () =>
          inWindow((client) =>
            Effect.andThen(client.findBranches({}), client.readReview({ folder })),
          ),
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'takes back what was viewed in either view',
  () =>
    Effect.gen(function* () {
      const { write, inWindow } = yield* start();

      yield* inWindow((client) => client.readReview({}));
      yield* write('code.ts', edited({ 5: 'five', 30: 'thirty', 50: 'fifty' }));

      yield* compare(
        inWindow,
        ({ review }, { since, whole }) =>
          Effect.gen(function* () {
            const show = (view: 'since' | 'whole') => whole.showLoaded({ id: review.id, view });

            yield* since.saveMarks({ marks: [{ index: 0, viewed: true }] });

            const { review: all } = yield* show('whole');
            const index = all.files.findIndex(({ path }) => path === 'code.ts');

            yield* whole.saveMarks({ marks: [{ index, viewed: false }] });
            expect((yield* show('since')).marks).toMatchObject({ viewed: [], parts: [] });
          }),
        nothing,
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'keeps what was on screen, also when the window closes at once',
  () =>
    Effect.gen(function* () {
      const { files, folders, inWindow } = yield* start();

      yield* inWindow((client) => client.readReview({}));

      const names = files.readDirectory(folders.data + '/loads', { recursive: true });

      const kept = yield* names.pipe(
        Effect.map((all) => all.filter((name) => name.endsWith('.gz'))),
        Effect.orElseSucceed((): string[] => []),
        Effect.repeat({
          until: (found) => found.length > 0,
          schedule: Schedule.spaced('20 millis'),
          times: 100,
        }),
      );

      expect(kept).toHaveLength(1);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'keeps the marks that are not on screen when a mark among the edits is taken back',
  () =>
    Effect.gen(function* () {
      const { write, inWindow } = yield* start();
      const before = { old: [[5, 5]], new: [[5, 5]] } as const;
      const edit = { old: [[40, 40]], new: [[40, 40]] } as const;

      yield* inWindow(copy('Why?'));
      yield* write('code.ts', edited({ 5: 'five', 30: 'thirty', 40: 'forty', 50: 'fifty' }));

      yield* compare(
        inWindow,
        ({ review }, { since }) =>
          Effect.gen(function* () {
            const index = review.files.findIndex(({ path }) => path === 'code.ts');
            const others = removeLines(everyLine, edit);

            yield* since.saveMarks({ marks: [{ index, viewed: true }] });

            yield* since.saveMarks({
              marks: [
                { index, viewed: true, lines: edit },
                { index, viewed: false, lines: others },
              ],
            });

            const { marks } = yield* inWindow((client) => client.readReview({}));

            const both = [
              [5, 5],
              [40, 40],
            ];

            expect(marks.parts).toEqual([{ index: 0, left: 4, lines: { old: both, new: both } }]);
          }),
        (_, client) => client.saveMarks({ marks: [{ index: 0, viewed: true, lines: before }] }),
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);
