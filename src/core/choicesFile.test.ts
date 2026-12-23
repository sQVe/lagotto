import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Deferred, Effect, Fiber, FileSystem } from 'effect';
import { TestClock } from 'effect/testing';
import { expect } from 'vitest';

import type { ChoiceChanges } from './choices.ts';
import { savedChoices } from './choicesFile.ts';

/** Saves as a window of another host does. */
const save = (folder: string, changes: typeof ChoiceChanges.Type) =>
  savedChoices(folder).save(changes);

const defaults = {
  grouping: 'folder',
  markdown: 'rendered',
  layout: 'automatic',
  wrap: true,
  hideWhitespace: true,
  sidebar: true,
  hide: '',
  hideEverywhere: '',
  font: '',
  textSize: 13,
  tabWidth: 4,
  syntaxTheme: 'lagotto',
};

it.live('starts with the defaults and no complaint, then keeps what was saved', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = (yield* files.makeTempDirectoryScoped()) + '/new/lagotto';

    expect(yield* savedChoices(folder).read()).toEqual({ choices: defaults });
    yield* save(folder, { grouping: 'kind' });
    yield* save(folder, { filesWidth: 320 });

    expect(yield* savedChoices(folder).read()).toEqual({
      choices: { ...defaults, grouping: 'kind', filesWidth: 320 },
    });

    expect(yield* files.readDirectory(folder)).toEqual(['choices.json', 'choices.json.lock']);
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
          save(folder, { grouping: 'kind' }),
          save(folder, { markdown: 'source' }),
          save(folder, { filesWidth }),
        ],
        { concurrency: 'unbounded' },
      );

      expect(yield* savedChoices(folder).read()).toEqual({
        choices: { ...defaults, grouping: 'kind', markdown: 'source', filesWidth },
      });
    }
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps what is hidden in each repository apart from the choices for all', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();
    const { read, save: saveIn } = savedChoices(folder);

    yield* saveIn({ hide: '*.snap, ' }, '/one/.git');
    yield* saveIn({ hide: 'docs/', wrap: false }, '/two/.git');
    yield* saveIn({ sidebar: false }, '/one/.git');

    const all = { ...defaults, wrap: false, sidebar: false };

    expect(yield* read('/one/.git')).toEqual({ choices: { ...all, hide: '*.snap, ' } });
    expect(yield* read('/two/.git')).toEqual({ choices: { ...all, hide: 'docs/' } });
    expect(yield* read('/three/.git')).toEqual({ choices: all });

    yield* saveIn({ hide: '' }, '/one/.git');
    expect(yield* read('/one/.git')).toEqual({ choices: all });
    expect(yield* files.readFileString(folder + '/choices.json')).not.toContain('/one/.git');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('replaces a damaged file with the next choice', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();

    yield* files.writeFileString(folder + '/choices.json', '{"version":1,');
    const { choices, problem } = yield* savedChoices(folder).read();

    expect(choices).toEqual(defaults);
    expect(problem).toContain(folder + '/choices.json are damaged');
    yield* save(folder, { grouping: 'kind' });

    expect(yield* savedChoices(folder).read()).toEqual({
      choices: { ...defaults, grouping: 'kind' },
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps the choices of the previous format when the next one is saved', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();
    const path = folder + '/choices.json';
    const previous = '{"version":6,"grouping":"kind","wrap":false,"filesWidth":320}';
    const kept = { grouping: 'kind', wrap: false, filesWidth: 320 };

    yield* files.writeFileString(path, previous);
    expect(yield* savedChoices(folder).read()).toEqual({ choices: { ...defaults, ...kept } });
    yield* save(folder, { sidebar: false });
    const saved = { ...defaults, ...kept, sidebar: false };
    expect(yield* savedChoices(folder).read()).toEqual({ choices: saved });
    expect(yield* files.readFileString(path)).toContain('"version": 8');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps every choice of a file from before files could be hidden', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();

    const old = {
      grouping: 'kind',
      markdown: 'source',
      layout: 'unified',
      wrap: false,
      hideWhitespace: false,
      sidebar: false,
      filesWidth: 320,
    };

    yield* files.copyFile('src/core/fixtures/choicesVersion5.json', folder + '/choices.json');
    expect(yield* savedChoices(folder).read()).toEqual({ choices: { ...defaults, ...old } });
    yield* save(folder, { textSize: 16 });

    expect(yield* savedChoices(folder).read()).toEqual({
      choices: { ...defaults, ...old, textSize: 16 },
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('leaves the file of a newer Lagotto alone', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();
    const newer = '{"version":1000,"grouping":"kind"}';

    yield* files.writeFileString(folder + '/choices.json', newer);
    const { choices, problem } = yield* savedChoices(folder).read();
    const error = yield* Effect.flip(save(folder, { grouping: 'kind' }));

    expect(choices).toEqual(defaults);
    expect(problem).toContain('Update Lagotto');
    expect(error.message).toBe(problem);
    expect(yield* files.readFileString(folder + '/choices.json')).toBe(newer);
    expect(yield* files.readDirectory(folder)).toEqual(['choices.json', 'choices.json.lock']);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('says so when the file cannot be opened, and does not replace it', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();

    yield* files.makeDirectory(folder + '/choices.json');
    const { choices, problem } = yield* savedChoices(folder).read();
    const error = yield* Effect.flip(save(folder, { grouping: 'kind' }));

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

    const error = yield* Effect.flip(save(folder + '/file/lagotto', { grouping: 'kind' }));

    expect(error.message).toContain('could not save your choice');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('saves after a crash left the lock behind', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();
    const lock = folder + '/choices.json.lock';

    yield* files.makeDirectory(lock);
    yield* files.writeFileString(lock + '/crashed', '');
    yield* files.utimes(lock + '/crashed', new Date(0), new Date(0));
    yield* save(folder, { grouping: 'kind' });

    expect(yield* savedChoices(folder).read()).toEqual({
      choices: { ...defaults, grouping: 'kind' },
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

const steps = Array.from({ length: 9 }, (_, step) => step);

it.live.each(steps)('keeps both choices when a save stalls before file step %s', (step) =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();
    const lock = folder + '/choices.json.lock';
    const stalled = yield* Deferred.make<undefined>();
    const go = yield* Deferred.make<undefined>();
    let done = 0;

    const stall = <A, E>(operation: Effect.Effect<A, E>) =>
      Effect.suspend(() =>
        done++ === step
          ? Deferred.succeed(stalled, undefined).pipe(
              Effect.andThen(Deferred.await(go)),
              Effect.andThen(operation),
            )
          : operation,
      );

    const slow = yield* save(folder, { grouping: 'kind' }).pipe(
      Effect.updateService(FileSystem.FileSystem, (service) => ({
        ...service,
        makeDirectory: (...input) => stall(service.makeDirectory(...input)),
        makeTempDirectoryScoped: (...input) =>
          Effect.andThen(stall(Effect.void), service.makeTempDirectoryScoped(...input)),
        readFileString: (...input) => stall(service.readFileString(...input)),
        remove: (...input) => stall(service.remove(...input)),
        rename: (...input) => stall(service.rename(...input)),
        utimes: (...input) => stall(service.utimes(...input)),
        writeFileString: (...input) => stall(service.writeFileString(...input)),
      })),
      Effect.forkChild,
    );

    yield* Deferred.await(stalled);
    const holders = yield* files.readDirectory(lock).pipe(Effect.orElseSucceed(() => []));

    for (const holder of holders) {
      yield* files.utimes(lock + '/' + holder, new Date(0), new Date(0));
    }

    yield* save(folder, { markdown: 'source' });
    yield* Deferred.succeed(go, undefined);
    yield* Fiber.join(slow);

    expect(yield* savedChoices(folder).read()).toEqual({
      choices: { ...defaults, grouping: 'kind', markdown: 'source' },
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('reads a choice that is still being saved', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();
    const writing = yield* Deferred.make<undefined>();
    const choices = savedChoices(folder);

    const saving = yield* choices.save({ grouping: 'kind' }).pipe(
      Effect.updateService(FileSystem.FileSystem, (service) => ({
        ...service,
        writeFileString: (path, text, options) =>
          Deferred.succeed(writing, undefined).pipe(
            Effect.andThen(Effect.sleep('50 millis')),
            Effect.andThen(service.writeFileString(path, text, options)),
          ),
      })),
      Effect.forkChild,
    );

    yield* Deferred.await(writing);
    expect(yield* choices.read()).toEqual({ choices: { ...defaults, grouping: 'kind' } });
    yield* Fiber.join(saving);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('gives up on a file that never opens', () =>
  Effect.gen(function* () {
    const reading = yield* savedChoices('/stalled')
      .read()
      .pipe(
        Effect.updateService(FileSystem.FileSystem, (service) => ({
          ...service,
          readFileString: () => Effect.never,
        })),
        Effect.forkChild,
      );

    yield* TestClock.adjust('5 seconds');
    const { choices, problem } = yield* Fiber.join(reading);

    expect(choices).toEqual(defaults);
    expect(problem).toContain('takes too long');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.live('says so when what is hidden cannot be saved, because no repository is known', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();
    const { message } = yield* Effect.flip(save(folder, { hide: '*.snap' }));

    expect(message).toContain('Reload');
    expect(yield* savedChoices(folder).read()).toEqual({ choices: defaults });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
