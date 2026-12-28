import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Deferred, Effect, Fiber, FileSystem } from 'effect';
import { TestClock } from 'effect/testing';
import { expect } from 'vitest';

import type { ChoiceChanges } from './choices.ts';
import { savedChoices } from './file.ts';

// Lets Vitest's `--changed` see files this test reads without importing them.
import.meta.glob('./fixtures/*.json', { query: '?raw' });

const savedIn = (folder: string) => savedChoices({ data: folder, config: folder });

const opened = (name: string) => ({
  folder: '/' + name + '/.git',
  name,
  path: '/' + name,
  current: true,
});

/** Saves as a window of another host does. */
const save = (folder: string, changes: typeof ChoiceChanges.Type) => savedIn(folder).save(changes);

const defaults = {
  grouping: 'folder',
  rendered: true,
  layout: 'automatic',
  oneFile: false,
  wrap: true,
  hideWhitespace: true,
  sidebar: true,
  hide: '',
  hideEverywhere: '',
  elsewhere: {},
  names: {},
  compareWith: {},
  font: '',
  textSize: 13,
  tabWidth: 4,
  syntaxTheme: 'lagotto',
  editor: '',
  commentKey: 'shiftEnter',
  letters: true,
};

it.live('starts with the defaults and no complaint, then keeps what was saved', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = (yield* files.makeTempDirectoryScoped()) + '/new/lagotto';

    expect(yield* savedIn(folder).read()).toEqual({ repositories: [], choices: defaults });
    yield* save(folder, { grouping: 'kind' });
    yield* save(folder, { filesWidth: 320 });

    expect(yield* savedIn(folder).read()).toEqual({
      repositories: [],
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
          save(folder, { rendered: false }),
          save(folder, { filesWidth }),
        ],
        { concurrency: 'unbounded' },
      );

      expect(yield* savedIn(folder).read()).toEqual({
        repositories: [],
        choices: { ...defaults, grouping: 'kind', rendered: false, filesWidth },
      });
    }
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps what is hidden in each repository apart from the choices for all', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();
    const { read, save: saveIn } = savedIn(folder);

    yield* saveIn({ hide: '*.snap, ' }, '/one/.git');
    yield* saveIn({ hide: 'docs/', wrap: false }, '/two/.git');
    yield* saveIn({ sidebar: false }, '/one/.git');

    const all = { ...defaults, wrap: false, sidebar: false };

    expect(yield* read('/one/.git')).toEqual({
      repositories: [opened('one')],
      choices: { ...all, elsewhere: { '/two/.git': 'docs/' }, hide: '*.snap, ' },
    });

    expect(yield* read('/two/.git')).toEqual({
      repositories: [opened('two')],
      choices: { ...all, elsewhere: { '/one/.git': '*.snap, ' }, hide: 'docs/' },
    });

    expect(yield* read('/three/.git')).toEqual({
      repositories: [opened('three')],
      choices: { ...all, elsewhere: { '/one/.git': '*.snap, ', '/two/.git': 'docs/' } },
    });

    yield* saveIn({ hide: '' }, '/one/.git');

    expect(yield* read('/one/.git')).toEqual({
      repositories: [opened('one')],
      choices: { ...all, elsewhere: { '/two/.git': 'docs/' } },
    });

    expect(yield* files.readFileString(folder + '/choices.json')).not.toContain('/one/.git');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('replaces a damaged file with the next choice', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();

    yield* files.writeFileString(folder + '/choices.json', '{"version":1,');
    const { choices, problem } = yield* savedIn(folder).read();

    expect(choices).toEqual(defaults);
    expect(problem).toContain(folder + '/choices.json are damaged');
    yield* save(folder, { grouping: 'kind' });

    expect(yield* savedIn(folder).read()).toEqual({
      repositories: [],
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

    expect(yield* savedIn(folder).read()).toEqual({
      repositories: [],
      choices: { ...defaults, ...kept },
    });

    yield* save(folder, { sidebar: false });
    const saved = { ...defaults, ...kept, sidebar: false };
    expect(yield* savedIn(folder).read()).toEqual({ repositories: [], choices: saved });
    expect(yield* files.readFileString(path)).toContain('"version": 12');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps every choice of a file from before files could be hidden', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();

    const old = {
      grouping: 'kind',
      rendered: false,
      layout: 'unified',
      wrap: false,
      hideWhitespace: false,
      sidebar: false,
      filesWidth: 320,
    };

    yield* files.copyFile(
      'src/core/choices/fixtures/choicesVersion5.json',
      folder + '/choices.json',
    );

    expect(yield* savedIn(folder).read()).toEqual({
      repositories: [],
      choices: { ...defaults, ...old },
    });

    yield* save(folder, { textSize: 16 });

    expect(yield* savedIn(folder).read()).toEqual({
      repositories: [],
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
    const { choices, problem } = yield* savedIn(folder).read();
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
    const { choices, problem } = yield* savedIn(folder).read();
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

    expect(yield* savedIn(folder).read()).toEqual({
      repositories: [],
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
        open: (...input) => Effect.andThen(stall(Effect.void), service.open(...input)),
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

    yield* save(folder, { rendered: false });
    yield* Deferred.succeed(go, undefined);
    yield* Fiber.join(slow);

    expect(yield* savedIn(folder).read()).toEqual({
      repositories: [],
      choices: { ...defaults, grouping: 'kind', rendered: false },
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('reads a choice that is still being saved', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();
    const writing = yield* Deferred.make<undefined>();
    const choices = savedIn(folder);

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

    expect(yield* choices.read()).toEqual({
      repositories: [],
      choices: { ...defaults, grouping: 'kind' },
    });

    yield* Fiber.join(saving);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('gives up on a file that never opens', () =>
  Effect.gen(function* () {
    const reading = yield* savedIn('/stalled')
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

it.live('adds what is hidden in another project to what another window hid there', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();
    const there = folder + '/there';

    yield* files.makeDirectory(there);
    yield* save(folder, { elsewhere: { [there]: '*.snap' } });
    yield* save(folder, { wrap: false, alsoElsewhere: { [there]: ['*.lock'] } });

    expect(yield* savedIn(folder).read()).toMatchObject({
      choices: { hide: '', wrap: false, elsewhere: { [there]: '*.snap, *.lock' } },
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('says so when what is hidden cannot be saved, because no repository is known', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();

    for (const changes of [{ hide: '*.snap' }, { hideAlso: ['*.snap'] }]) {
      const { message } = yield* Effect.flip(save(folder, changes));

      expect(message).toContain('Reload');
    }

    expect(yield* savedIn(folder).read()).toEqual({ repositories: [], choices: defaults });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

const makeFolders = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const root = yield* files.makeTempDirectoryScoped();

  return { data: root + '/data/lagotto', config: root + '/config/lagotto', home: root };
});

const readJson = (path: string) =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((files) => files.readFileString(path)),
    Effect.map((text): unknown => JSON.parse(text)),
  );

it.live('saves what Settings shows apart from what belongs to this computer', () =>
  Effect.gen(function* () {
    const folders = yield* makeFolders;
    const choices = savedChoices(folders);

    yield* choices.save({ wrap: false, sidebar: false, hide: 'docs/' }, '/one/.git');
    expect(yield* readJson(folders.config + '/settings.json')).toEqual({ version: 5, wrap: false });

    expect(yield* readJson(folders.data + '/choices.json')).toEqual({
      version: 12,
      sidebar: false,
      hidden: { '/one/.git': 'docs/' },
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('moves the settings of an older Lagotto, and what was chosen since wins', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folders = yield* makeFolders;
    const choices = savedChoices(folders);
    const old = '{"version":8,"grouping":"kind","markdown":"source","wrap":false,"textSize":16}';
    const kept = { ...defaults, grouping: 'kind', rendered: false, wrap: true, textSize: 16 };

    yield* files.makeDirectory(folders.data, { recursive: true });
    yield* files.writeFileString(folders.data + '/choices.json', old);
    yield* choices.save({ wrap: true });
    expect((yield* choices.read()).choices).toEqual(kept);
    yield* choices.moveSettings;
    expect((yield* choices.read()).choices).toEqual(kept);

    expect(yield* readJson(folders.config + '/settings.json')).toEqual({
      version: 5,
      rendered: false,
      wrap: true,
      textSize: 16,
    });

    expect(yield* readJson(folders.data + '/choices.json')).toEqual({
      version: 12,
      grouping: 'kind',
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps old settings where they are while the new file cannot be used', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folders = yield* makeFolders;
    const choices = savedChoices(folders);

    yield* files.makeDirectory(folders.data, { recursive: true });
    yield* files.makeDirectory(folders.config, { recursive: true });
    yield* files.writeFileString(folders.data + '/choices.json', '{"version":8,"wrap":false}');
    yield* files.writeFileString(folders.config + '/settings.json', '{');
    yield* choices.moveSettings;
    yield* choices.save({ sidebar: false });

    const { choices: now, settingsProblem } = yield* choices.read();

    expect(now).toEqual({ ...defaults, wrap: false, sidebar: false });

    expect(settingsProblem).toContain(
      'Your settings in ' + folders.config + '/settings.json are damaged',
    );

    expect(yield* files.readFileString(folders.config + '/settings.json')).toBe('{');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('changes the file that a link leads to, and keeps the link', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folders = yield* makeFolders;
    const link = folders.config + '/settings.json';
    const real = folders.home + '/dotfiles/lagotto.json';

    yield* files.makeDirectory(folders.config, { recursive: true });
    yield* files.makeDirectory(folders.home + '/dotfiles');
    yield* files.writeFileString(real, '{"version":1,"wrap":false}');
    yield* files.symlink(real, link);
    yield* savedChoices(folders).save({ textSize: 16 });
    expect(yield* files.readLink(link)).toBe(real);
    expect(yield* readJson(real)).toEqual({ version: 5, wrap: false, textSize: 16 });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('remembers the repositories that were opened, and forgets the ones that are gone', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folders = yield* makeFolders;
    const choices = savedChoices(folders);

    const [web, api, gone] = ['/web/.git', '/api/.git', '/gone/.git'].map(
      (path) => folders.home + path,
    ) as [string, string, string];

    for (const folder of [web, api, gone]) {
      yield* files.makeDirectory(folder, { recursive: true });
      yield* choices.remember(folder);
    }

    yield* choices.save({ hide: 'dist/' }, api);
    yield* files.remove(folders.home + '/gone', { recursive: true });

    const { choices: now, repositories } = yield* choices.read(web);

    expect(now).toMatchObject({ hide: '', elsewhere: { [api]: 'dist/' } });

    expect(repositories).toEqual([
      { folder: api, name: 'api', path: '~/api', current: false },
      { folder: web, name: 'web', path: '~/web', current: true },
    ]);

    const another = folders.home + '/another/.git';

    yield* files.makeDirectory(another, { recursive: true });
    yield* choices.remember(another);

    expect(yield* readJson(folders.data + '/choices.json')).toMatchObject({
      opened: [web, api, another],
    });

    yield* choices.save({ elsewhere: { [api]: '' } }, web);
    expect((yield* choices.read(api)).choices.hide).toBe('');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('leaves out a removed repository until it is opened again, and keeps what it hides', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();
    const [shop, web] = [folder + '/shop/.git', folder + '/web/.git'];
    const { read, remember, removed, setRemoved } = savedIn(folder);

    const listed = Effect.map(read(web), ({ repositories }) =>
      repositories.map(({ name }) => name),
    );

    for (const repository of [shop, web]) {
      yield* files.makeDirectory(repository, { recursive: true });
      yield* remember(repository);
    }

    // What it hides must not bring it back.
    yield* save(folder, { elsewhere: { [shop]: 'dist/' } });
    yield* setRemoved(shop, true);

    expect(yield* listed).toEqual(['web']);
    expect(yield* removed).toEqual([shop]);

    // The one on screen is always there, also right after it was removed.
    yield* setRemoved(web, true);
    expect(yield* listed).toEqual(['web']);
    yield* setRemoved(web, false);

    yield* setRemoved(shop, false);
    expect(yield* listed).toEqual(['shop', 'web']);
    yield* setRemoved(shop, true);
    yield* remember(shop);

    expect(yield* listed).toEqual(['shop', 'web']);
    expect((yield* read(shop)).choices.hide).toBe('dist/');
    expect(yield* removed).toEqual([]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('counts a repository as opened only once the reader opened it', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folders = yield* makeFolders;
    const { hasOpened, remember, save: keep } = savedChoices(folders);
    const [visited, chosen] = [folders.home + '/one/.git', folders.home + '/two/.git'] as const;

    expect(yield* hasOpened(visited)).toBe(false);

    for (const folder of [visited, chosen]) {
      yield* files.makeDirectory(folder, { recursive: true });
    }

    yield* remember(visited);
    yield* keep({ hide: 'dist/' }, chosen);
    expect(yield* hasOpened(visited)).toBe(true);
    expect(yield* hasOpened(chosen)).toBe(false);

    yield* files.writeFileString(folders.data + '/choices.json', '{');
    expect(yield* hasOpened(visited)).toBe(false);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('does not replace a damaged file only to remember a repository', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folders = yield* makeFolders;

    yield* files.makeDirectory(folders.data, { recursive: true });
    yield* files.writeFileString(folders.data + '/choices.json', '{');
    yield* savedChoices(folders).remember('/one/.git');
    expect(yield* files.readFileString(folders.data + '/choices.json')).toBe('{');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('saves what it can when the settings cannot be saved', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folders = yield* makeFolders;
    const choices = savedChoices(folders);

    yield* files.makeDirectory(folders.config, { recursive: true });
    yield* files.writeFileString(folders.config + '/settings.json', '{"version":1000}');

    const error = yield* Effect.flip(choices.save({ wrap: false, sidebar: false }));

    expect(error.message).toContain('Update Lagotto');
    expect((yield* choices.read()).choices).toEqual({ ...defaults, sidebar: false });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('makes the file that a link leads to, and keeps the link', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folders = yield* makeFolders;
    const link = folders.config + '/settings.json';

    yield* files.makeDirectory(folders.config, { recursive: true });
    yield* files.makeDirectory(folders.home + '/dotfiles');
    yield* files.symlink('../../dotfiles/lagotto.json', link);
    yield* savedChoices(folders).save({ textSize: 16 });
    expect(yield* files.readLink(link)).toBe('../../dotfiles/lagotto.json');

    expect(yield* readJson(folders.home + '/dotfiles/lagotto.json')).toEqual({
      version: 5,
      textSize: 16,
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('stops an older Lagotto from saving before it moves the settings', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folders = yield* makeFolders;
    const path = folders.data + '/choices.json';
    const seen: unknown[] = [];

    yield* files.makeDirectory(folders.data, { recursive: true });
    yield* files.writeFileString(path, '{"version":8,"wrap":false}');

    yield* savedChoices(folders).moveSettings.pipe(
      Effect.updateService(FileSystem.FileSystem, (service) => ({
        ...service,
        rename: (from, to) =>
          to.endsWith('/settings.json')
            ? readJson(path).pipe(
                Effect.tap((now) => Effect.sync(() => seen.push(now))),
                Effect.provideService(FileSystem.FileSystem, files),
                Effect.andThen(service.rename(from, to)),
              )
            : service.rename(from, to),
      })),
    );

    expect(seen).toEqual([{ version: 12, wrap: false }]);
    expect(yield* readJson(path)).toEqual({ version: 12 });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('calls a repository what the reader does, until the name is empty', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();
    const [shop, web] = [folder + '/shop/.git', folder + '/web/.git'];
    const { read, remember, names } = savedIn(folder);

    const listed = Effect.map(read(web), ({ repositories }) =>
      repositories.map(({ name, folderName }) => [name, folderName]),
    );

    for (const repository of [shop, web]) {
      yield* files.makeDirectory(repository, { recursive: true });
      yield* remember(repository);
    }

    yield* save(folder, { names: { [shop]: ' Zoo ' } });
    yield* save(folder, { names: { [web]: 'Front' } });

    expect(yield* listed).toEqual([
      ['Front', 'web'],
      ['Zoo', 'shop'],
    ]);

    yield* save(folder, { names: { [shop]: ' ' } });

    expect(yield* listed).toEqual([
      ['Front', 'web'],
      ['shop', undefined],
    ]);

    expect(yield* names).toEqual({ [web]: 'Front' });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('finds the branch that counts as the default one, until it is empty', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const folder = yield* files.makeTempDirectoryScoped();
    const { findDefault } = savedIn(folder);

    expect(yield* findDefault('/shop/.git')).toBeUndefined();
    yield* save(folder, { compareWith: { '/shop/.git': ' dev ', '/web/.git': 'next' } });
    expect(yield* findDefault('/shop/.git')).toBe('dev');
    yield* save(folder, { compareWith: { '/shop/.git': '' } });
    expect(yield* findDefault('/shop/.git')).toBeUndefined();
    expect(yield* findDefault('/web/.git')).toBe('next');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
