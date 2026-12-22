import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import { expect } from 'vitest';

import { readChoices, saveChoices } from './choicesFile.ts';

const defaults = { grouping: 'folder', markdown: 'rendered' };

it.live('starts with the defaults and no complaint, then keeps what was saved', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = (yield* files.makeTempDirectoryScoped()) + '/new/lagotto';

    expect(yield* readChoices(folder)).toEqual({ choices: defaults });
    yield* saveChoices(folder, { grouping: 'kind' });
    yield* saveChoices(folder, { filesWidth: 320 });

    expect(yield* readChoices(folder)).toEqual({
      choices: { ...defaults, grouping: 'kind', filesWidth: 320 },
    });

    expect(yield* files.readDirectory(folder)).toEqual(['choices.json']);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps every choice when windows save at the same time', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();

    for (let round = 0; round < 10; round++) {
      const filesWidth = 300 + round;

      yield* files.remove(folder + '/choices.json', { force: true });

      yield* Effect.all(
        [
          saveChoices(folder, { grouping: 'kind' }),
          saveChoices(folder, { markdown: 'source' }),
          saveChoices(folder, { filesWidth }),
        ],
        { concurrency: 'unbounded' },
      );

      expect(yield* readChoices(folder)).toEqual({
        choices: { grouping: 'kind', markdown: 'source', filesWidth },
      });
    }
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('replaces a damaged file with the next choice', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();

    yield* files.writeFileString(folder + '/choices.json', '{"version":1,');
    const { choices, problem } = yield* readChoices(folder);

    expect(choices).toEqual(defaults);
    expect(problem).toContain(folder + '/choices.json are damaged');
    yield* saveChoices(folder, { grouping: 'kind' });
    expect(yield* readChoices(folder)).toEqual({ choices: { ...defaults, grouping: 'kind' } });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('leaves the file of a newer Lagotto alone', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();
    const newer = '{"version":1000,"grouping":"kind"}';

    yield* files.writeFileString(folder + '/choices.json', newer);
    const { choices, problem } = yield* readChoices(folder);
    const error = yield* Effect.flip(saveChoices(folder, { grouping: 'kind' }));

    expect(choices).toEqual(defaults);
    expect(problem).toContain('Update Lagotto');
    expect(error.message).toBe(problem);
    expect(yield* files.readFileString(folder + '/choices.json')).toBe(newer);
    expect(yield* files.readDirectory(folder)).toEqual(['choices.json']);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('says so when the file cannot be opened, and does not replace it', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();

    yield* files.makeDirectory(folder + '/choices.json');
    const { choices, problem } = yield* readChoices(folder);
    const error = yield* Effect.flip(saveChoices(folder, { grouping: 'kind' }));

    expect(choices).toEqual(defaults);
    expect(problem).toContain('cannot open');
    expect(error.message).toBe(problem);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('says so when the folder cannot be made', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();

    yield* files.writeFileString(folder + '/file', '');
    const error = yield* Effect.flip(saveChoices(folder + '/file/lagotto', { grouping: 'kind' }));

    expect(error.message).toContain('could not save your choice');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('saves after a crash left the lock behind', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();
    const lock = folder + '/choices.json.lock';

    yield* files.makeDirectory(lock);
    yield* files.utimes(lock, new Date(0), new Date(0));
    yield* saveChoices(folder, { grouping: 'kind' });
    expect(yield* readChoices(folder)).toEqual({ choices: { ...defaults, grouping: 'kind' } });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
