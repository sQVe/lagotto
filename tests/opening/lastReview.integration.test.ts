import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem, Schedule, Struct } from 'effect';
import { expect } from 'vitest';

import { createFixture } from '../../scripts/fixture.ts';
import { host } from '../../src/app/host.ts';
import { NothingOpen, ReviewError } from '../../src/core/review.ts';
import { makeFolders } from '../hosts/makeFolders.ts';
import { windowsOf } from '../hosts/windowsOf.ts';
import type { ReviewsClient } from '../hosts/windowsOf.ts';
import { runGit } from '../runGit.ts';

process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

/** A repository with a second worktree, and a way to start Lagotto again and again. */
const prepare = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const outside = yield* files.realPath(yield* files.makeTempDirectoryScoped());
  const folders = yield* makeFolders;
  const main = outside + '/shop';
  const topic = outside + '/topic';

  yield* files.makeDirectory(main);
  yield* createFixture(main);
  yield* runGit(main, ['worktree', 'add', '-q', '-b', 'topic', topic]);

  const start = Effect.fnUntraced(function* <A, E>(
    use: (client: ReviewsClient) => Effect.Effect<A, E>,
    named?: string,
  ) {
    const picker = { pick: Effect.succeed(topic), isDropped: () => Effect.succeed(false) };
    const isTrial = named === outside + '/trial';

    return yield* windowsOf(yield* host(named, folders, isTrial, picker))(use);
  }, Effect.scoped);

  /** Opens a folder that the reader named, and waits until that is saved. */
  const visit = (folder: string) =>
    start(
      (client) =>
        Effect.gen(function* () {
          yield* client.readReview({});

          yield* client.findOpened().pipe(
            Effect.repeat({
              until: ({ reviews }) => reviews[0]?.folder === folder,
              schedule: Schedule.spaced('20 millis'),
            }),
          );
        }),
      folder,
    );

  return { files, folders, main, topic, outside, start, visit };
});

const failsWith = (client: ReviewsClient) => Effect.flip(client.readReview({}));

it.live('opens the last review again without a folder, and nothing the first time', () =>
  Effect.gen(function* () {
    const { main, topic, start, visit } = yield* prepare;

    yield* start((client) =>
      Effect.gen(function* () {
        expect(yield* failsWith(client)).toBeInstanceOf(NothingOpen);
        expect((yield* client.findOpened()).reviews).toEqual([]);
      }),
    );

    yield* visit(main);
    yield* visit(topic);

    const { review } = yield* start((client) => client.readReview({}));

    expect(review).toMatchObject({ folder: topic, branch: 'topic' });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('opens the folder that the reader picks when nothing is open', () =>
  Effect.gen(function* () {
    const { topic, start } = yield* prepare;

    const { review } = yield* start((client) =>
      Effect.gen(function* () {
        yield* failsWith(client);
        const folder = yield* client.findProject({});

        return yield* client.readReview({ folder: folder ?? '' });
      }),
    );

    expect(review.folder).toBe(topic);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('leaves the last review alone in a trial', () =>
  Effect.gen(function* () {
    const { main, topic, outside, start, visit } = yield* prepare;
    const trial = outside + '/trial';

    yield* visit(topic);
    yield* runGit(main, ['worktree', 'add', '-q', '-b', 'trial', trial]);
    yield* visit(trial);

    const { review } = yield* start((client) => client.readReview({}));

    expect(review.folder).toBe(topic);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('opens no other branch when the last one is gone, but lists those opened last', () =>
  Effect.gen(function* () {
    const { files, main, topic, start, visit } = yield* prepare;

    yield* visit(main);
    yield* visit(topic);
    yield* files.remove(topic, { recursive: true });

    yield* start((client) =>
      Effect.gen(function* () {
        expect(yield* failsWith(client)).toBeInstanceOf(NothingOpen);
        const { reviews } = yield* client.findOpened();

        expect(reviews).toMatchObject([
          { folder: main, name: 'feature', project: { name: 'shop' }, isOutdated: false },
        ]);

        const { review } = yield* client.readReview({ folder: main });

        expect(review.folder).toBe(main);
      }),
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('opens and lists no review of a project that was removed, until it is put back', () =>
  Effect.gen(function* () {
    const { main, start, visit } = yield* prepare;

    yield* visit(main);

    yield* start((client) =>
      Effect.gen(function* () {
        const { review } = yield* client.readReview({});
        const { repository } = review;

        yield* client.setRemoved({ repository, isRemoved: true });
        expect(yield* failsWith(client)).toBeInstanceOf(NothingOpen);
        expect((yield* client.findOpened()).reviews).toEqual([]);

        yield* client.setRemoved({ repository, isRemoved: false });
        expect((yield* client.findOpened()).reviews).toMatchObject([{ folder: main }]);
        expect((yield* client.readReview({})).review.folder).toBe(main);
      }),
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('opens the folder of the start no more once its project is removed, until it is back', () =>
  Effect.gen(function* () {
    const { main, start } = yield* prepare;

    yield* start(
      (client) =>
        Effect.gen(function* () {
          const { repository } = (yield* client.readReview({})).review;

          yield* client.setRemoved({ repository, isRemoved: true });
          expect(yield* failsWith(client)).toBeInstanceOf(NothingOpen);

          yield* client.setRemoved({ repository, isRemoved: false });
          expect((yield* client.readReview({})).review.folder).toBe(main);
        }),
      main,
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('does not go back to a project that another host removed', () =>
  Effect.gen(function* () {
    const { main, start } = yield* prepare;

    yield* start(
      (client) =>
        Effect.gen(function* () {
          const { repository } = (yield* client.readReview({})).review;

          yield* start((other) => other.setRemoved({ repository, isRemoved: true })).pipe(
            Effect.provide(NodeServices.layer),
          );

          expect(yield* failsWith(client)).toBeInstanceOf(NothingOpen);
          expect((yield* client.findOpened()).reviews).toEqual([]);
        }),
      main,
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('says why the last review cannot be read, and still lists it', () =>
  Effect.gen(function* () {
    const { files, main, start, visit } = yield* prepare;

    yield* visit(main);
    yield* files.writeFileString(main + '/.git/index', 'Damaged.');

    yield* start((client) =>
      Effect.gen(function* () {
        expect(yield* failsWith(client)).toBeInstanceOf(ReviewError);
        const { reviews } = yield* client.findOpened();

        expect(reviews).toMatchObject([{ folder: main, name: 'feature' }]);
      }),
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('says why the last review is not known when the file with the visits is damaged', () =>
  Effect.gen(function* () {
    const { files, folders, main, start, visit } = yield* prepare;

    yield* visit(main);
    yield* files.writeFileString(folders.data + '/opened.json', '{');

    const problem = yield* start(failsWith);

    expect(problem instanceof ReviewError && problem.message).toContain('are damaged');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('lists nothing when the repository of the last review is gone', () =>
  Effect.gen(function* () {
    const { files, main, start, visit } = yield* prepare;

    yield* visit(main);
    yield* files.remove(main, { recursive: true });

    yield* start((client) =>
      Effect.gen(function* () {
        expect(yield* failsWith(client)).toBeInstanceOf(NothingOpen);
        expect((yield* client.findOpened()).reviews).toEqual([]);
      }),
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('says that a listed review is gone when its whole repository moved', () =>
  Effect.gen(function* () {
    const { files, main, outside, start, visit } = yield* prepare;

    yield* visit(main);

    yield* start((client) =>
      Effect.gen(function* () {
        yield* client.findOpened();
        yield* files.rename(main, outside + '/moved');
        const problem = yield* Effect.flip(client.readReview({ folder: main }));

        expect(problem).toMatchObject({
          message: 'There is no worktree in ' + main + ' any more.',
        });
      }),
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('opens no other branch that took the place of the last one, but lists it', () =>
  Effect.gen(function* () {
    const { files, topic, start, visit } = yield* prepare;

    yield* visit(topic);
    yield* files.writeFileString(topic + '/new.txt', 'New.\n');

    const findOutdated = start((client) =>
      Effect.map(client.findOpened(), ({ reviews }) =>
        reviews.map((review) => Struct.pick(review, ['name', 'isOutdated', 'isMoved'])),
      ),
    );

    expect(yield* findOutdated).toEqual([{ name: 'topic', isOutdated: true }]);
    yield* runGit(topic, ['checkout', '-q', '-b', 'later']);
    expect(yield* start(failsWith)).toBeInstanceOf(NothingOpen);
    expect(yield* findOutdated).toEqual([{ name: 'later', isOutdated: false, isMoved: true }]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
