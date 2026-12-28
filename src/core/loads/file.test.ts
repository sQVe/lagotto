import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Duration, Effect, FileSystem } from 'effect';
import { TestClock } from 'effect/testing';
import { expect } from 'vitest';

import { savedLoads } from './file.ts';
import { loadsFormat } from './loads.ts';

// Lets Vitest's `--changed` see files this test reads without importing them.
import.meta.glob('./fixtures/*.json', { query: '?raw' });

const topic = { repository: '/code/one/.git', branch: 'refs/heads/topic' };
const other = { repository: '/code/one/.git', branch: 'refs/heads/other' };

const loaded = (text: string, opened = 1) => ({
  opened,
  base: 'base',
  head: 'head',
  print: text,
  patch: Buffer.from(text),
});

const start = Effect.fn('start')(function* () {
  const files = yield* FileSystem.FileSystem;
  const data = (yield* files.makeTempDirectoryScoped()) + '/new/lagotto';

  const patches = Effect.gen(function* () {
    const names = yield* files.readDirectory(data + '/loads', { recursive: true });

    return names.filter((name) => name.endsWith('.gz')).map((name) => data + '/loads/' + name);
  });

  return { files, data, patches };
});

it.live('finds the load before on the same branch, for every host', () =>
  Effect.gen(function* () {
    const { data } = yield* start();
    const first = yield* savedLoads(data).remember(topic, loaded('one'));

    expect(first.start).toBeUndefined();
    yield* savedLoads(data).remember(other, loaded('elsewhere'));

    const second = yield* savedLoads(data).remember(topic, loaded('two', 2));

    expect(second.start).toEqual({
      opened: 1,
      base: 'base',
      head: 'head',
      patch: Buffer.from('one'),
      isCopied: false,
    });

    expect(second.id).not.toBe(first.id);

    // Loading the same changes again is no new load.
    expect(yield* savedLoads(data).remember(topic, loaded('two', 3))).toEqual(second);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('does without a patch that is gone or damaged', () =>
  Effect.gen(function* () {
    const { files, data, patches } = yield* start();

    yield* savedLoads(data).remember(topic, loaded('one'));

    const [patch = ''] = yield* patches;

    yield* files.writeFileString(patch, 'not compressed');

    const second = yield* savedLoads(data).remember(topic, loaded('two'));

    expect(second.start).toBeUndefined();
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('does without a patch that is larger than any it saves', () =>
  Effect.gen(function* () {
    const { files, data, patches } = yield* start();

    yield* savedLoads(data).remember(topic, loaded('one'));

    const [patch = ''] = yield* patches;

    yield* files.writeFile(patch, gzipSync(Buffer.alloc(67_108_865)));

    const second = yield* savedLoads(data).remember(topic, loaded('two'));

    expect(second.start).toBeUndefined();
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('refuses changes that are too large to compare', () =>
  Effect.gen(function* () {
    const { data } = yield* start();
    const patch = Buffer.alloc(67_108_865);

    const saving = savedLoads(data).remember(topic, { ...loaded('one'), patch });
    const error = yield* Effect.flip(saving);

    expect(error.message).toContain('They are too large.');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('forgets the code of a branch that nobody opened for 90 days', () =>
  Effect.gen(function* () {
    const { data, patches } = yield* start();

    yield* TestClock.setTime(Date.now());

    const { remember, forgetOld } = savedLoads(data);

    yield* remember(topic, loaded('one'));
    yield* forgetOld;
    expect(yield* patches).toHaveLength(1);

    yield* TestClock.adjust(Duration.days(92));
    yield* forgetOld;
    expect(yield* patches).toEqual([]);

    const { start: found } = yield* remember(topic, loaded('two'));

    expect(found).toBeUndefined();
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps no patch that nothing is compared with', () =>
  Effect.gen(function* () {
    const { files, data, patches } = yield* start();
    const { remember } = savedLoads(data);

    for (const opened of [1, 2, 3, 4, 5, 6, 7, 8]) {
      yield* remember(topic, loaded('load ' + opened, opened));
    }

    expect(yield* patches).toHaveLength(5);

    const names = yield* files.readDirectory(data + '/loads');
    const list = data + '/loads/' + (names.find((name) => name.endsWith('.json')) ?? '');

    // The list of a newer Lagotto, which this one must not replace.
    yield* files.writeFileString(list, '{ "version": 99 }');

    const error = yield* Effect.flip(remember(topic, loaded('load 9', 9)));

    expect(error.message).toContain('Update Lagotto');
    expect(yield* patches).toHaveLength(5);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('leaves the patches of a newer Lagotto alone', () =>
  Effect.gen(function* () {
    const { files, data, patches } = yield* start();

    yield* TestClock.setTime(Date.now());

    const { remember, forgetOld } = savedLoads(data);

    yield* remember(topic, loaded('one'));

    const names = yield* files.readDirectory(data + '/loads');
    const list = data + '/loads/' + (names.find((name) => name.endsWith('.json')) ?? '');

    yield* files.writeFileString(list, '{ "version": 99 }');
    yield* TestClock.adjust(Duration.days(92));
    yield* forgetOld;
    expect(yield* patches).toHaveLength(1);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it('reads what an earlier Lagotto saved', () => {
  const text = readFileSync(new URL('./fixtures/loadsVersion1.json', import.meta.url), 'utf8');
  const read = loadsFormat.parse(text);
  const written = read.state === 'saved' ? loadsFormat.format(read.saved) : '';

  expect(JSON.parse(written)).toEqual(JSON.parse(text));
  expect(loadsFormat.parse(text.replace('"version": 1', '"version": 2')).state).toBe('newer');
  expect(loadsFormat.parse(text.replace('"opened"', '"open"')).state).toBe('damaged');
});
