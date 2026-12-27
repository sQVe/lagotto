import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Duration, Effect, FileSystem } from 'effect';
import { TestClock } from 'effect/testing';
import { expect } from 'vitest';

import type { Place } from '../savedFile/branchFile.ts';
import { savedViewed as savedFor } from './file.ts';
import type { NewMark } from './viewed.ts';

const savedViewed = (folder: string) => {
  const viewed = savedFor(folder);

  const save = (place: Place, marks: readonly NewMark[]) =>
    viewed.save(place, { marks, places: [], renamed: [] }, 1);

  return { ...viewed, save };
};

const topic = { repository: '/code/one/.git', branch: 'refs/heads/topic' };
const other = { repository: '/code/one/.git', branch: 'refs/heads/other' };
const elsewhere = { repository: '/code/two/.git', branch: 'refs/heads/topic' };
const changes = { lines: ['a'], places: [1], rest: 'r' };
const mark = (path: string) => [{ path, deleted: false, viewed: true, changes }];

const readName = Effect.fn('readName')(function* (folder: string) {
  const files = yield* FileSystem.FileSystem;
  const names = yield* files.readDirectory(folder + '/viewed');

  return names.find((name) => name.endsWith('.json')) ?? '';
});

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
      { path: 'one.ts', deleted: false, viewed: false, changes },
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
    const name = yield* readName(folder);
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
    const name = yield* readName(folder);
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
    const viewed = savedViewed(folder);
    const start = new Date(0);

    yield* viewed.save(other, mark('two.ts'));
    const old = folder + '/viewed/' + (yield* readName(folder));

    const untouched = [folder + '/viewed/notes.json', folder + '/choices.json'];

    for (const path of untouched) {
      yield* files.writeFileString(path, '{"files":["notes"]}');
    }

    yield* Effect.forEach([old, ...untouched], (path) => files.utimes(path, start, start));
    yield* viewed.save(topic, mark('one.ts'));
    yield* viewed.open(topic);

    yield* TestClock.adjust(Duration.days(80));
    yield* viewed.open(topic);
    yield* TestClock.adjust(Duration.days(11));
    yield* viewed.forgetOld;
    expect(yield* files.readFileString(old)).toContain('two.ts');

    yield* TestClock.adjust('1 second');
    yield* viewed.forgetOld;
    expect(yield* files.readFileString(old)).not.toContain('two.ts');
    expect((yield* viewed.open(topic)).saved.files).toHaveLength(1);

    for (const path of untouched) {
      expect(yield* files.readFileString(path)).toBe('{"files":["notes"]}');
    }
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('takes no mark from over 90 days ago along into a new save', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();
    const viewed = savedViewed(folder);

    yield* viewed.save(topic, mark('one.ts'));
    yield* viewed.open(topic);
    yield* TestClock.adjust(Duration.days(90));
    expect((yield* viewed.open(topic)).saved.files).toHaveLength(1);

    yield* TestClock.adjust(Duration.days(91));
    expect((yield* viewed.open(topic)).saved.files).toEqual([]);

    yield* viewed.save(topic, mark('two.ts'));
    expect((yield* viewed.open(topic)).saved.files.map(({ path }) => path)).toEqual(['two.ts']);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
