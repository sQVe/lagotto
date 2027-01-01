import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import { ChildProcessSpawner } from 'effect/process';
import { expect } from 'vitest';

import { readReview } from '../src/core/git/git.ts';
import { runGit } from './runGit.ts';

// The review reads Git with the user's configuration, so keep a developer's settings out.
process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

const start = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const root = yield* files.makeTempDirectoryScoped();

  const write = (texts: Readonly<Record<string, string>>) =>
    Effect.forEach(Object.entries(texts), ([name, text]) =>
      files.writeFileString(root + '/' + name, text + '\n'),
    );

  yield* runGit(root, ['init', '-q', '-b', 'main']);
  yield* runGit(root, ['config', 'user.name', 'Lagotto']);
  yield* runGit(root, ['config', 'user.email', 'fixture@example.invalid']);
  yield* runGit(root, ['config', 'commit.gpgSign', 'false']);

  yield* write({ 'price.ts': 'export const total = 1;' });

  return { root, write };
});

const open = Effect.gen(function* () {
  const { root, write } = yield* start;

  yield* write({
    'old.ts': "import { total } from './price';\nshow(total);\nexport const a = 1;\nconst b = 2;",
    'far é.ts': "import { total } from './price';\n\nprint(total);",
    'gone.ts': "import { total } from './price';\ndrop(total);",
    'notes.md': 'total',
  });

  yield* runGit(root, ['add', '.']);
  yield* runGit(root, ['commit', '-qm', 'Base']);
  yield* runGit(root, ['switch', '-qc', 'feature']);
  yield* runGit(root, ['mv', 'old.ts', 'new.ts']);
  yield* runGit(root, ['rm', '-q', 'gone.ts']);

  yield* write({
    'price.ts': '// The price.\nexport const total = 2;',
    'more.ts': "import { total } from './price';\nitem.total;",
  });

  return { review: yield* readReview(root), write };
}).pipe(
  Effect.map(({ review, write }) => {
    const indexOf = (name: string) => review.files.findIndex(({ path }) => path === name);

    return { review, write, indexOf };
  }),
);

it.effect('finds a name in the files of the review and in those it leaves alone', () =>
  Effect.gen(function* () {
    const { review, write, indexOf } = yield* open;

    // A later edit must not reach the open review.
    yield* write({ 'far é.ts': '', 'price.ts': '' });

    const found = yield* review.findName({
      path: 'far é.ts',
      side: 'after',
      line: 3,
      character: 7,
    });

    expect(found).toMatchObject({
      name: 'total',
      definitions: {
        total: 1,
        places: [
          {
            file: indexOf('price.ts'),
            path: 'price.ts',
            line: 2,
            excerpt: ['export const ', 'total', ' = 2;'],
          },
        ],
      },
      unknown: { total: 1, places: [{ path: 'more.ts', line: 2 }] },
    });

    const uses = found?.uses.places.map(({ file, path, line }) => [file, path, line]) ?? [];

    expect(uses.slice(-2)).toEqual([
      [undefined, 'far é.ts', 1],
      [undefined, 'far é.ts', 3],
    ]);

    const inReview = [
      [indexOf('more.ts'), 'more.ts', 1],
      [indexOf('new.ts'), 'new.ts', 1],
      [indexOf('new.ts'), 'new.ts', 2],
    ] as const;

    // The changed files come in the order of the review.
    const inOrder = inReview.toSorted(([a], [b]) => a - b);

    expect(uses.slice(0, -2)).toEqual(inOrder);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('finds a name in the version that the review compares with', () =>
  Effect.gen(function* () {
    const { review } = yield* open;
    const at = { path: 'new.ts', side: 'before', line: 2, character: 5 } as const;
    const found = yield* review.findName(at);

    expect(found?.definitions.places).toMatchObject([{ path: 'price.ts', line: 1 }]);

    const paths = new Set(found?.uses.places.map(({ path }) => path));

    expect(found?.uses.total).toBe(6);
    expect(paths).toEqual(new Set(['old.ts', 'gone.ts', 'far é.ts']));

    expect(yield* review.findName({ ...at, character: 4 })).toBeUndefined();
    expect(yield* review.findName({ ...at, path: 'more.ts' })).toBeUndefined();
    expect(yield* review.findName({ ...at, path: 'notes.md', line: 1 })).toBeUndefined();
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('says how many files are too long, and reads one that Git no longer tracks', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const { root, write } = yield* start;
    const use = "import { total } from './price';\nshow(total);";

    yield* write({ 'long.ts': use + '//'.repeat(600_000), 'cached.ts': use });
    yield* runGit(root, ['add', '.']);
    yield* runGit(root, ['commit', '-qm', 'Base']);
    yield* runGit(root, ['switch', '-qc', 'feature']);
    yield* runGit(root, ['rm', '-q', '--cached', 'cached.ts']);

    expect(yield* files.exists(root + '/cached.ts')).toBe(true);

    const { findName } = yield* readReview(root);
    const found = yield* findName({ path: 'cached.ts', side: 'after', line: 2, character: 5 });

    expect(found).toMatchObject({ definitions: { places: [{ path: 'price.ts' }] }, tooLong: 1 });
  }).pipe(Effect.provide(NodeServices.layer)),
);

const script = (code: string) => '<script setup>\n' + code + '\n</script>';

it.effect('counts the files in other languages that may use a name', () =>
  Effect.gen(function* () {
    const { root, write } = yield* start;

    yield* write({
      'cart.ts': 'export const items = 1;\nconst subtotal = 1;\nexport default subtotal;',
      'Old.vue': script("import { total } from './price';"),
      'Changed.vue': script(''),
      'Other.vue': script('const subtotal = 1;'),
      'Default.vue': script("import sum from './cart';"),
      'notes.md': 'The total of an order.',
    });

    yield* runGit(root, ['add', '.']);
    yield* runGit(root, ['commit', '-qm', 'Base']);
    yield* runGit(root, ['switch', '-qc', 'feature']);

    yield* write({
      'price.ts': 'export const total = 2;\nconst own = 1;',
      'Changed.vue': script("import { total } from './price';"),
      'New.vue': script('const totals = 1;'),
    });

    const { findName } = yield* readReview(root);
    const total = { path: 'price.ts', side: 'after', line: 1, character: 13 } as const;

    const countAt = (at: Parameters<typeof findName>[0]) =>
      Effect.map(findName(at), (found) => found?.otherLanguages);

    expect(yield* countAt(total)).toBe(2);
    expect(yield* countAt({ ...total, side: 'before' })).toBe(1);
    expect(yield* countAt({ ...total, line: 2, character: 6 })).toBe(0);
    // An import gives a default a name of its own.
    expect(yield* countAt({ ...total, path: 'cart.ts', line: 2, character: 6 })).toBe(2);
    expect(yield* countAt({ ...total, path: 'cart.ts' })).toBe(0);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('finds uses in unchanged files when the reader lets Git always color what it finds', () =>
  Effect.gen(function* () {
    const { root, write } = yield* start;

    yield* write({ 'use.ts': "import { total } from './price';\nshow(total);" });
    yield* runGit(root, ['add', '.']);
    yield* runGit(root, ['commit', '-qm', 'Base']);
    yield* runGit(root, ['config', 'color.grep', 'always']);
    yield* write({ 'price.ts': 'export const total = 2;' });

    const { findName } = yield* readReview(root);
    const found = yield* findName({ path: 'price.ts', side: 'after', line: 1, character: 13 });

    expect(found?.uses.places).toMatchObject([
      { path: 'use.ts', line: 1 },
      { path: 'use.ts', line: 2 },
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('gives the whole start of a line, which its colors depend on', () =>
  Effect.gen(function* () {
    const { root, write } = yield* start;
    const lead = "const text = 'words that are longer than what a list shows' + ";

    yield* write({ 'use.ts': "import { total } from './price';\n" + lead + 'total;' });
    yield* runGit(root, ['add', '.']);
    yield* runGit(root, ['commit', '-qm', 'Base']);

    const { findName } = yield* readReview(root);

    const found = yield* findName({
      path: 'use.ts',
      side: 'after',
      line: 2,
      character: lead.length,
    });

    expect(found?.uses.places.at(-1)?.excerpt).toEqual([lead, 'total', ';']);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('counts embedded code with mixed case file endings in both versions', () =>
  Effect.gen(function* () {
    const { root, write } = yield* start;

    yield* write({ 'Test.HTML': script('total()') });
    yield* runGit(root, ['add', '.']);
    yield* runGit(root, ['commit', '-qm', 'Base']);
    yield* write({ 'New.hTmL': script('total()') });

    const { findName } = yield* readReview(root);
    const at = { path: 'price.ts', line: 1, character: 13 };

    expect((yield* findName({ ...at, side: 'before' }))?.otherLanguages).toBe(1);
    expect((yield* findName({ ...at, side: 'after' }))?.otherLanguages).toBe(2);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('keeps letters in a word and counts Svelte store reads in both versions', () =>
  Effect.gen(function* () {
    const { root, write } = yield* start;

    yield* write({
      'price.ts': 'export const total = 1;\nexport const store = 2;',
      'Old.vue': script('étotal + total界'),
      'Old.svelte': '{$store}',
    });

    yield* runGit(root, ['add', '.']);
    yield* runGit(root, ['commit', '-qm', 'Base']);

    yield* write({
      'New.vue': script('étotal + total界'),
      'New.svelte': '{$store}',
    });

    const { findName } = yield* readReview(root);
    const at = { path: 'price.ts', line: 1, character: 13 };

    const store = { ...at, line: 2 };

    expect((yield* findName({ ...at, side: 'before' }))?.otherLanguages).toBe(0);
    expect((yield* findName({ ...at, side: 'after' }))?.otherLanguages).toBe(0);
    expect((yield* findName({ ...store, side: 'before' }))?.otherLanguages).toBe(1);
    expect((yield* findName({ ...store, side: 'after' }))?.otherLanguages).toBe(2);
  }).pipe(Effect.provide(NodeServices.layer)),
);

const importsOf = (names: readonly string[]) =>
  names.map((name) => `import { ${name} } from './all';\n`).join('');

it.effect('starts no more commands for a file that imports many others', () =>
  Effect.gen(function* () {
    const { root, write } = yield* start;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    let started = 0;

    const counting = ChildProcessSpawner.make((command) => {
      started += 1;

      return spawner.spawn(command);
    });

    const helpers = Array.from({ length: 12 }, (_, index) => 'helper' + index);
    const use = "import { total } from './price';\nshow(total);";

    for (const name of helpers) {
      yield* write({ [name + '.ts']: `export const ${name} = 1;` });
    }

    const passedOn = helpers.map((name) => `export { ${name} } from './${name}';`);

    yield* write({
      'all.ts': passedOn.join('\n'),
      'app.ts': importsOf(helpers.slice(0, 1)) + use,
    });

    yield* runGit(root, ['add', '.']);
    yield* runGit(root, ['commit', '-qm', 'Base']);

    const lookUp = Effect.gen(function* () {
      const { findName } = yield* readReview(root);

      started = 0;

      const found = yield* findName({ path: 'price.ts', side: 'after', line: 1, character: 13 });

      return { uses: found?.uses.total, started };
    }).pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, counting));

    const few = yield* lookUp;

    yield* write({ 'app.ts': importsOf(helpers) + use });
    yield* runGit(root, ['commit', '-qam', 'More']);

    const many = yield* lookUp;

    expect(few.uses).toBe(2);
    expect(few.started).toBeGreaterThan(0);
    expect(many).toEqual(few);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('reads the passing line and caller count from the requested side', () =>
  Effect.gen(function* () {
    const { root, write } = yield* start;

    const source =
      "import {total} from './price';\nfunction show({amount}) { return amount; }\nshow({amount:total});";

    yield* write({ 'show.ts': source });
    yield* runGit(root, ['add', '.']);
    yield* runGit(root, ['commit', '-qm', 'Base']);
    yield* runGit(root, ['switch', '-qc', 'feature']);
    yield* write({ 'show.ts': source + '\nshow({amount:0});' });

    const review = yield* readReview(root);
    const at = { path: 'show.ts', line: 2, character: 33 };
    const before = yield* review.findName({ ...at, side: 'before' });
    const after = yield* review.findName({ ...at, side: 'after' });

    expect(before?.definitions.places[0]?.path).toBe('price.ts');
    expect(before?.passedIn?.places[0]).toMatchObject({ path: 'show.ts', line: 3, start: 6 });
    expect(after?.stopped).toBe(2);
    expect(after?.passedIn).toBeUndefined();
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('says who leads to a new name, and which function some lines are in', () =>
  Effect.gen(function* () {
    const { root, write } = yield* start;
    const same = 'export const same = 1;\n'.repeat(20);

    yield* write({
      'menu.ts': 'export const list = () => {\n  return [];\n};',
      'old.ts': 'export const kept = () => 1;\n' + same,
    });

    yield* runGit(root, ['add', '.']);
    yield* runGit(root, ['commit', '-qm', 'Base']);
    yield* runGit(root, ['switch', '-qc', 'feature']);
    yield* runGit(root, ['mv', 'old.ts', 'moved.ts']);

    yield* write({
      'add.ts': 'export const add = () => {\n  return 1;\n};\nexport const twice = () => add();',
      'menu.ts':
        "import { twice } from './add';\nexport const list = () => {\n  return [twice()];\n};",
      'moved.ts':
        "import { rare } from './rare';\nexport const kept = () => rare2();\n" +
        same +
        'const rare2 = () => rare();',
      'rare.ts': 'export const rare = () => 1;',
    });

    const { findName, files } = yield* readReview(root);
    const indexOf = (name: string) => files.findIndex(({ path }) => path === name);
    const lines = { path: 'add.ts', side: 'after', line: 2, character: 0, last: 3 } as const;
    const found = yield* findName(lines);

    expect(found).toMatchObject({
      name: 'add',
      uses: { total: 1 },
      callers: {
        total: 2,
        places: [
          { caller: { name: 'twice', isNew: true }, file: indexOf('add.ts'), line: 4, start: 27 },
          { caller: { name: 'list', isNew: false }, file: indexOf('menu.ts'), line: 3, start: 10 },
        ],
      },
    });

    // Git follows the file to its new name, so what is in it was there before.
    const moved = yield* findName({ path: 'rare.ts', side: 'after', line: 1, character: 13 });

    expect(moved?.callers?.places).toMatchObject([
      { caller: { name: 'rare2', isNew: true } },
      { caller: { name: 'kept', isNew: false }, path: 'moved.ts' },
    ]);

    expect(yield* findName({ ...lines, line: 1, last: 4 })).toBeUndefined();
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('knows the functions of a file that Git no longer tracks', () =>
  Effect.gen(function* () {
    const { root, write } = yield* start;

    yield* write({ 'cached.ts': 'export const kept = () => 1;' });
    yield* runGit(root, ['add', '.']);
    yield* runGit(root, ['commit', '-qm', 'Base']);
    yield* runGit(root, ['switch', '-qc', 'feature']);
    yield* runGit(root, ['rm', '-q', '--cached', 'cached.ts']);

    yield* write({
      'cached.ts':
        "import { once } from './once';\nconst next = () => once();\nexport const kept = () => next();",
      'once.ts': 'export const once = () => 1;',
    });

    const { findName } = yield* readReview(root);
    const found = yield* findName({ path: 'once.ts', side: 'after', line: 1, character: 13 });

    expect(found?.callers?.places).toMatchObject([
      { caller: { name: 'next', isNew: true } },
      { caller: { name: 'kept', isNew: false } },
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);
