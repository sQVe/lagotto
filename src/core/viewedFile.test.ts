import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Duration, Effect, FileSystem } from 'effect';
import { TestClock } from 'effect/testing';
import { expect } from 'vitest';

import { savedViewed } from './viewedFile.ts';

const topic = { repository: '/code/one/.git', branch: 'refs/heads/topic' };
const other = { repository: '/code/one/.git', branch: 'refs/heads/other' };
const elsewhere = { repository: '/code/two/.git', branch: 'refs/heads/topic' };
const changes = { lines: ['a'], rest: 'r' };
const mark = (path: string) => [{ path, deleted: false, changes }];

const paths = Effect.fn('paths')(function* (folder: string, place: typeof topic) {
  const { saved } = yield* savedViewed(folder).open(place);

  return saved.files.map(({ path }) => path).toSorted();
});

it.live('keeps the marks of each repository and branch apart, for every host', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = (yield* files.makeTempDirectoryScoped()) + '/new/lagotto';

    expect(yield* paths(folder, topic)).toEqual([]);
    yield* savedViewed(folder).save(topic, mark('one.ts'));
    yield* savedViewed(folder).save(topic, mark('two.ts'));
    yield* savedViewed(folder).save(other, mark('three.ts'));

    expect(yield* paths(folder, topic)).toEqual(['one.ts', 'two.ts']);
    expect(yield* paths(folder, other)).toEqual(['three.ts']);
    expect(yield* paths(folder, elsewhere)).toEqual([]);

    yield* savedViewed(folder).save(topic, [
      { path: 'one.ts', deleted: false, changes: undefined },
    ]);

    expect(yield* paths(folder, topic)).toEqual(['two.ts']);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps every mark when windows save at the same time', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();
    const names = Array.from({ length: 12 }, (_, index) => 'file-' + (index + 10));

    yield* Effect.forEach(names, (name) => savedViewed(folder).save(topic, mark(name)), {
      concurrency: 'unbounded',
    });

    expect(yield* paths(folder, topic)).toEqual(names);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('says so when the file is damaged, and replaces it with the next mark', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();

    yield* savedViewed(folder).save(topic, mark('one.ts'));
    const [name = ''] = yield* files.readDirectory(folder + '/viewed');
    const path = folder + '/viewed/' + name;
    const text = yield* files.readFileString(path);

    yield* files.writeFileString(path, text.slice(0, -5));
    const { saved, problem } = yield* savedViewed(folder).open(topic);

    expect(saved.files).toEqual([]);
    expect(problem).toContain('Your viewed files in ' + path + ' are damaged');
    yield* savedViewed(folder).save(topic, mark('two.ts'));
    expect(yield* paths(folder, topic)).toEqual(['two.ts']);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('leaves the file of a newer Lagotto alone', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();

    yield* savedViewed(folder).save(topic, mark('one.ts'));
    const [name = ''] = yield* files.readDirectory(folder + '/viewed');
    const path = folder + '/viewed/' + name;
    const newer = '{"version":1000}';

    yield* files.writeFileString(path, newer);
    const { open, save } = savedViewed(folder);
    const { problem } = yield* open(topic);
    const saving = save(topic, mark('two.ts'));
    const error = yield* Effect.flip(saving);

    expect(problem).toContain('saves no marks');
    expect(error.message).toBe(problem);
    expect(yield* files.readFileString(path)).toBe(newer);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('forgets a branch nobody opened for 90 days, and nothing else', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();
    const own = folder + '/viewed/';
    const viewed = savedViewed(folder);

    yield* viewed.save(topic, mark('one.ts'));
    yield* viewed.save(other, mark('two.ts'));
    yield* files.writeFileString(own + 'notes.json', '{}');
    yield* files.writeFileString(folder + '/choices.json', '{}');

    for (const entry of yield* files.readDirectory(own)) {
      yield* files.utimes(own + entry, new Date(0), new Date(0));
    }

    yield* files.utimes(folder + '/choices.json', new Date(0), new Date(0));
    yield* viewed.open(other);

    yield* TestClock.adjust(Duration.days(60));
    yield* viewed.open(topic);
    yield* TestClock.adjust(Duration.days(30));
    yield* viewed.forgetOld;
    expect(yield* files.readDirectory(own)).toHaveLength(5);

    yield* TestClock.adjust('1 second');
    yield* viewed.forgetOld;
    expect(yield* files.readFileString(own + 'notes.json')).toBe('{}');
    expect(yield* files.exists(folder + '/choices.json')).toBe(true);
    expect((yield* viewed.open(topic)).saved.files).toHaveLength(1);
    expect((yield* viewed.open(other)).saved.files).toEqual([]);

    yield* TestClock.adjust(Duration.days(89));
    yield* viewed.forgetOld;
    expect((yield* viewed.open(topic)).saved.files).toHaveLength(1);

    yield* TestClock.adjust(Duration.days(91));
    expect((yield* viewed.open(topic)).saved.files).toEqual([]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('shows no marks from 90 days ago, also when it cannot forget them', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();
    const viewed = savedViewed(folder);

    yield* viewed.save(topic, mark('one.ts'));
    const [name = ''] = yield* files.readDirectory(folder + '/viewed');

    yield* files.utimes(folder + '/viewed/' + name, new Date(0), new Date(0));
    yield* TestClock.adjust(Duration.days(91));

    const opened = yield* viewed.open(topic).pipe(
      Effect.updateService(FileSystem.FileSystem, (service) => ({
        ...service,
        makeTempDirectoryScoped: () => service.makeTempDirectoryScoped({ directory: '/missing' }),
      })),
    );

    expect(opened.saved.files).toEqual([]);
    expect((yield* viewed.open(topic)).saved.files).toEqual([]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
