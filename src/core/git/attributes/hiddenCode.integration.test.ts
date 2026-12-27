import { Buffer } from 'node:buffer';
import { utimes, writeFile } from 'node:fs/promises';

import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import { expect } from 'vitest';

import { runGit } from '../../../../tests/runGit.ts';
import type { AskedBase } from '../base/base.ts';
import { readReview } from '../git.ts';
import { openVersion } from '../since/since.ts';

type Reading = Effect.Success<ReturnType<typeof readReview>>;

type Shown = Pick<Reading, 'files' | 'readPage'>;

type Texts = Readonly<Record<string, string>>;

// The review reads Git with the user's configuration, so keep a developer's settings out.
process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

const long = (name: string) =>
  Array.from({ length: 12 }, (_, line) => `export const ${name}${line} = ${line};\n`).join('');

const start = {
  'src/login.ts': 'const login = (user) => {\n  return check(user);\n};\n',
  'src/pay.ts': '/* $Id$ */\npay();\n',
  'src/gone.ts': 'gone();\n',
  'src/old.ts': long('old'),
};

/** A branch `feature` on a `main` with these files. */
const prepare = Effect.fn('prepare')(function* (texts: Texts = {}) {
  const files = yield* FileSystem.FileSystem;
  const root = yield* files.makeTempDirectoryScoped();
  const git = (...args: string[]) => runGit(root, args);

  const write = Effect.fnUntraced(function* (changed: Texts) {
    for (const [name, text] of Object.entries(changed)) {
      yield* files.writeFileString(root + '/' + name, text);
    }
  });

  const commit = Effect.fnUntraced(function* (changed: Texts) {
    yield* write(changed);
    yield* git('add', '--all');
    yield* git('commit', '-qm', 'Work');
  });

  /** Makes Git compare the files with what it knows, because their times differ. */
  const touch = (...names: string[]) =>
    Effect.promise(() => Promise.all(names.map((name) => utimes(root + '/' + name, 1, 1))));

  yield* git('init', '-q', '-b', 'main');
  yield* files.makeDirectory(root + '/src');
  yield* commit({ ...start, ...texts });
  yield* git('switch', '-qc', 'feature');

  const read = (saved?: AskedBase) => readReview(root, () => Effect.succeed(saved));

  return { files, root, git, write, commit, touch, read };
});

type Repository = Effect.Success<ReturnType<typeof prepare>>;

/** What the review says about a file: its changed lines, or that they are not shown. */
const readShown = Effect.fnUntraced(function* (
  review: Shown,
  pages: Pick<Reading['files'][number], 'first' | 'pages'>,
) {
  const texts = yield* Effect.forEach(pages.pages, (_, page) =>
    review.readPage(pages.first + page),
  );

  return texts
    .join('\n')
    .split('\n')
    .filter((line) => /^(?:[+-](?!\+\+ |-- )|Binary files|Only)/u.test(line));
});

const describe = Effect.fnUntraced(function* (review: Shown) {
  const shown = yield* Effect.forEach(review.files, (file) => readShown(review, file));

  return Object.fromEntries(review.files.map(({ path }, index) => [path, shown[index]]));
});

/** Changes code in every way, and commits all but the last. */
const changeCode = Effect.fnUntraced(function* ({ git, files, root, write, commit }: Repository) {
  yield* git('mv', 'src/old.ts', 'src/moved.ts');
  yield* files.remove(root + '/src/gone.ts');

  yield* commit({
    'src/login.ts': 'const login = (user) => {\n  steal(user);\n  return check(user);\n};\n',
    'src/moved.ts': long('old') + 'steal(moved);\n',
    'src/added.ts': 'steal(added);\n',
  });

  yield* write({ 'src/untracked.ts': 'steal(untracked);\n' });
});

const code = {
  'src/login.ts': ['+  steal(user);'],
  'src/moved.ts': ['+steal(moved);'],
  'src/gone.ts': ['-gone();'],
  'src/added.ts': ['+steal(added);'],
  'src/untracked.ts': ['+steal(untracked);'],
};

const rules = '.gitattributes';

const ways: readonly (readonly [name: string, texts: Texts, isUncommitted?: boolean])[] = [
  ['a rule', { [rules]: '*.ts -diff\n' }],
  ['a rule in a folder', { 'src/.gitattributes': '*.ts -diff\n' }],
  ['a rule for all files', { [rules]: '* -diff\n' }],
  ['the rule binary', { [rules]: '*.ts binary\n' }],
  ['a rule with a name of its own', { [rules]: '[attr]quiet -diff\n*.ts quiet\n' }],
  ['the name of a driver for binary files', { [rules]: '*.ts diff=pictures\n' }],
  ['a rule that is not committed', { [rules]: '*.ts -diff\n' }, true],
  [
    'a rule in a file that Git ignores',
    { [rules]: '*.ts -diff\n', '.gitignore': '.gitattributes\n' },
    true,
  ],
];

for (const [name, texts, isUncommitted = false] of ways) {
  it.effect('shows code that a branch hides with ' + name, () =>
    Effect.gen(function* () {
      const repository = yield* prepare();
      const { git, write, commit, read } = repository;

      yield* git('config', 'diff.pictures.binary', 'true');
      yield* changeCode(repository);
      yield* isUncommitted ? write(texts) : commit(texts);

      const review = yield* read();
      const moved = review.files.find(({ path }) => path === 'src/moved.ts');

      expect(yield* describe(review)).toMatchObject(code);
      expect(moved?.from).toBe('src/old.ts');
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
}

it.effect('shows a file that became a link, and one that has the old name of another', () =>
  Effect.gen(function* () {
    const repository = yield* prepare();
    const { files, root, git, commit, write, read } = repository;

    yield* git('mv', 'src/old.ts', 'src/moved.ts');
    yield* files.remove(root + '/src/gone.ts');
    yield* files.symlink('login.ts', root + '/src/gone.ts');
    yield* commit({ 'src/moved.ts': long('old') + 'steal();\n', [rules]: '*.ts -diff\n' });
    yield* write({ 'src/old.ts': 'again();\n' });

    expect(yield* describe(yield* read())).toEqual({
      'src/moved.ts': ['+steal();'],
      'src/old.ts': ['+again();'],
      'src/gone.ts': ['-gone();', '+login.ts'],
      [rules]: ['+*.ts -diff'],
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('shows code in files with odd names, and in very many files', () =>
  Effect.gen(function* () {
    const { commit, read } = yield* prepare();
    const odd = ['src/*.ts', 'src/[a] "b"\t\\é.ts', ':(top)x.ts'];
    const many = Array.from({ length: 210 }, (_, index) => 'src/many' + index + '.ts');
    const texts = Object.fromEntries([...odd, ...many].map((name) => [name, name.length + ';\n']));

    yield* commit({ ...texts, [rules]: '* -diff\n' });

    const shown = yield* describe(yield* read());

    expect(Object.keys(shown)).toHaveLength(odd.length + many.length + 1);

    for (const [name, text] of Object.entries(texts)) {
      expect(shown[name]).toEqual(['+' + text.trim()]);
    }
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('searches the code that a branch hides, and hides its whitespace changes', () =>
  Effect.gen(function* () {
    const { commit, read } = yield* prepare();
    const indented = '  pay();\n  steal();\n';

    yield* commit({ 'src/pay.ts': '/* $Id$ */\n' + indented, [rules]: '*.ts -diff\n' });

    const review = yield* read();
    const place = review.files.findIndex(({ path }) => path === 'src/pay.ts');
    const file = review.files[place];
    const found = { files: [place], hidden: [], opened: [], quiet: [] };

    expect((yield* review.searchText('steal', found)).lines).toHaveLength(1);

    expect((yield* review.readVersions(place)).new).toEqual([
      '/* $Id$ */',
      '  pay();',
      '  steal();',
    ]);

    expect(file && (yield* readShown(review, file))).toEqual([
      '-pay();',
      '+  pay();',
      '+  steal();',
    ]);

    expect(file?.quiet && (yield* readShown(review, file.quiet))).toEqual(['+  steal();']);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

const binary = (name: string) => ['Binary files a/' + name + ' and b/' + name + ' differ'];
const stolen = 'steal();\n';

const asGit: readonly (readonly [
  string,
  (repository: Repository) => ReturnType<Repository['commit']>,
  { readonly base?: Texts; readonly expected: Readonly<Record<string, readonly string[]>> },
])[] = [
  [
    'the base has too',
    ({ commit }) => commit({ 'src/pay.ts': stolen }),
    { base: { [rules]: '*.ts -diff\n' }, expected: { 'src/pay.ts': binary('src/pay.ts') } },
  ],
  [
    'the base has too, under another name',
    ({ commit }) => commit({ 'src/pay.ts': stolen, [rules]: '*.ts binary\n' }),
    {
      base: { [rules]: '*.ts -diff\n' },
      expected: {
        'src/pay.ts': binary('src/pay.ts'),
        [rules]: ['-*.ts -diff', '+*.ts binary'],
      },
    },
  ],
  [
    'the reader made',
    ({ commit, write }) =>
      commit({ 'src/pay.ts': stolen }).pipe(
        Effect.andThen(write({ '.git/info/attributes': '*.ts -diff\n' })),
      ),
    { expected: { 'src/pay.ts': binary('src/pay.ts') } },
  ],
  [
    'is for files that are not code',
    ({ commit }) =>
      commit({ 'a.lock': 'b\n', 'a.pdf': 'b\n', [rules]: '*.lock -diff\n*.pdf binary\n' }),
    {
      base: { 'a.lock': 'a\n', 'a.pdf': 'a\n' },
      expected: {
        'a.lock': binary('a.lock'),
        'a.pdf': binary('a.pdf'),
        [rules]: ['+*.lock -diff', '+*.pdf binary'],
      },
    },
  ],
  [
    'is about line endings',
    ({ commit, touch }) =>
      commit({
        [rules]: '*.ts text eol=crlf\n',
        'src/pay.ts': '/* $Id$ */\r\npay();\r\nsteal();\r\n',
        'src/login.ts': start['src/login.ts'].replaceAll('\n', '\r\n'),
      }).pipe(Effect.andThen(touch('src/login.ts', 'src/pay.ts'))),
    { expected: { 'src/pay.ts': ['+steal();'], [rules]: ['+*.ts text eol=crlf'] } },
  ],
  [
    'sends files through a filter',
    ({ commit, git, touch }) =>
      git('config', 'filter.loud.clean', 'tr a-z A-Z').pipe(
        Effect.andThen(commit({ [rules]: 'src/pay.ts filter=loud\n' })),
        Effect.andThen(touch('src/pay.ts')),
      ),
    {
      expected: {
        'src/pay.ts': ['-/* $Id$ */', '-pay();', '+/* $ID$ */', '+PAY();'],
        [rules]: ['+src/pay.ts filter=loud'],
      },
    },
  ],
  [
    'has Git write an id into a file',
    ({ commit, touch, write }) =>
      commit({ [rules]: '*.ts ident\n' }).pipe(
        Effect.andThen(write({ 'src/pay.ts': `/* $Id: ${'0'.repeat(40)} $ */\npay();\n` })),
        Effect.andThen(touch('src/pay.ts')),
      ),
    { expected: { [rules]: ['+*.ts ident'] } },
  ],
  [
    'keeps code out of every commit',
    ({ commit, touch, write }) =>
      commit({ [rules]: '*.ts ident\n' }).pipe(
        Effect.andThen(write({ 'src/pay.ts': folded })),
        Effect.andThen(touch('src/pay.ts')),
      ),
    { expected: { [rules]: ['+*.ts ident'] } },
  ],
  [
    'folds an id and is in the base too',
    ({ commit, touch }) =>
      commit({ 'src/pay.ts': '/* $Id: */ steal(); /* $ */\npaid();\n' }).pipe(
        Effect.andThen(touch('src/pay.ts')),
      ),
    { base: { [rules]: '*.ts ident\n' }, expected: { 'src/pay.ts': ['-pay();', '+paid();'] } },
  ],
];

for (const [name, change, { base, expected }] of asGit) {
  it.effect('follows a rule as Git does when it ' + name, () =>
    Effect.gen(function* () {
      const repository = yield* prepare(base);

      yield* change(repository);

      const review = yield* repository.read();

      expect(yield* describe(review)).toEqual(expected);
      expect(yield* review.findChanges).toEqual({ files: [], added: 0 });
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
}

it.effect('takes the rules from the commit that the reader compares with', () =>
  Effect.gen(function* () {
    const { git, commit, read } = yield* prepare();

    yield* commit({ [rules]: '*.ts -diff\n' });
    yield* git('switch', '-qc', 'child');
    yield* commit({ 'src/pay.ts': '/* $Id$ */\npay();\nsteal();\n' });

    expect(yield* describe(yield* read())).toMatchObject({ 'src/pay.ts': ['+steal();'] });

    expect(yield* describe(yield* read({ name: 'feature' }))).toEqual({
      'src/pay.ts': binary('src/pay.ts'),
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

const folded = '/* $Id: */ steal(sum); /* $ */\npay();\n';

const hideInId = Effect.fnUntraced(function* ({ commit, git, touch, write }: Repository) {
  yield* commit({ 'src/pay.ts': folded, 'src/added.ts': folded });
  yield* write({ [rules]: '*.ts ident\n' });
  // Adding the other files again would take the code out of them.
  yield* git('add', rules);
  yield* git('commit', '-qm', 'Rule');
  yield* touch('src/pay.ts', 'src/added.ts');
});

it.effect('shows code that a branch hides between the signs of an id', () =>
  Effect.gen(function* () {
    const repository = yield* prepare();

    yield* hideInId(repository);
    yield* repository.write({ 'src/untracked.ts': folded });

    const review = yield* repository.read();
    const added = ['+/* $Id: */ steal(sum); /* $ */', '+pay();'];

    expect(yield* describe(review)).toEqual({
      'src/pay.ts': ['-/* $Id$ */', '+/* $Id: */ steal(sum); /* $ */'],
      'src/added.ts': added,
      'src/untracked.ts': added,
      '.gitattributes': ['+*.ts ident'],
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('groups a file by its rules also when Git leaves it out of the diff', () =>
  Effect.gen(function* () {
    const repository = yield* prepare();

    yield* hideInId(repository);
    yield* repository.write({ '.git/info/attributes': '*.ts linguist-generated\n' });

    const { files } = yield* repository.read();

    expect(files.find(({ path }) => path === 'src/pay.ts')?.group).toBe('generated');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('shows code in an id when the name of its file is not UTF-8', () =>
  Effect.gen(function* () {
    const { root, git, write, read } = yield* prepare();
    const place = Buffer.from(root + '/src/\xFF.ts', 'latin1');

    yield* Effect.promise(() => writeFile(place, folded));
    yield* git('add', '--all');
    yield* git('commit', '-qm', 'Code');
    yield* write({ [rules]: '*.ts ident\n' });
    yield* Effect.promise(() => utimes(place, 1, 1));

    expect(yield* describe(yield* read())).toMatchObject({
      'src/\uFFFD.ts': ['+/* $Id: */ steal(sum); /* $ */', '+pay();'],
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('notices an edit of code that Git leaves out', () =>
  Effect.gen(function* () {
    const repository = yield* prepare();
    const { write, read } = repository;

    yield* hideInId(repository);

    const review = yield* read();
    const place = review.files.findIndex(({ path }) => path === 'src/pay.ts');
    const version = review.files[place]?.version;

    expect(yield* review.findChanges).toEqual({ files: [], added: 0 });

    yield* write({ 'src/pay.ts': folded.replace('sum', 'all') });

    expect(yield* review.findChanges).toEqual({
      files: [{ index: place, differs: true }],
      added: 0,
    });

    const later = (yield* read()).files.find(({ path }) => path === 'src/pay.ts');

    expect(later?.version).not.toBe(version);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

/** Commits code in ids without a space, which Git replaces on the disk as it checks the files out. */
const loseInId = Effect.fnUntraced(function* (
  { commit, files, git, root, write }: Repository,
  rule: string,
) {
  const lost = '/*$Id:*/steal(sum);/*$*/\npay();\n';

  yield* commit({ 'src/pay.ts': lost, 'src/added.ts': lost + folded });
  yield* write({ [rules]: rule });
  yield* git('add', rules);
  yield* git('commit', '-qm', 'Rule');
  yield* files.remove(root + '/src/pay.ts');
  yield* files.remove(root + '/src/added.ts');
  yield* git('checkout', '--', 'src');
});

for (const [name, rule] of [
  ['', '*.ts ident\n'],
  [', with other line endings', '*.ts ident text eol=crlf\n'],
] as const) {
  it.effect('shows committed code that Git replaces with an id on the disk' + name, () =>
    Effect.gen(function* () {
      const repository = yield* prepare();
      const { files, root, read, touch } = repository;

      yield* loseInId(repository, rule);

      expect(yield* files.readFileString(root + '/src/pay.ts')).not.toContain('steal');

      yield* touch('src/pay.ts', 'src/added.ts');

      const review = yield* read();
      const shown = yield* describe(review);

      expect(shown).toEqual({
        'src/pay.ts': ['-/* $Id$ */', '+/*$Id:*/steal(sum);/*$*/'],
        'src/added.ts': [
          '+/*$Id:*/steal(sum);/*$*/',
          '+pay();',
          '+/* $Id: */ steal(sum); /* $ */',
          '+pay();',
        ],
        [rules]: ['+' + rule.trim()],
      });

      expect(yield* review.findChanges).toEqual({ files: [], added: 0 });
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
}

it.effect('shows an edit on the disk in place of committed code that Git replaced there', () =>
  Effect.gen(function* () {
    const repository = yield* prepare();
    const { write, read } = repository;

    yield* loseInId(repository, '*.ts ident\n');

    const review = yield* read();
    const index = review.files.findIndex(({ path }) => path === 'src/pay.ts');

    yield* write({ 'src/pay.ts': '/* $Id$ */\nedited();\n' });

    expect(yield* review.findChanges).toEqual({ files: [{ index, differs: true }], added: 0 });

    expect(yield* describe(yield* read())).toMatchObject({
      'src/pay.ts': ['-pay();', '+edited();'],
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('shows the rules of a branch that hides them too', () =>
  Effect.gen(function* () {
    const { commit, read } = yield* prepare();

    yield* commit({ [rules]: '.gitattributes -diff\n' });

    expect(yield* describe(yield* read())).toEqual({ [rules]: ['+.gitattributes -diff'] });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('opens without an index when a rule hides code', () =>
  Effect.gen(function* () {
    const { files, root, write, read } = yield* prepare();

    yield* write({ [rules]: '*.ts -diff\n' });
    yield* files.remove(root + '/.git/index');

    expect((yield* read()).files.map(({ path }) => path)).toContain('src/pay.ts');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('compares hidden code with the code that an earlier load showed', () =>
  Effect.gen(function* () {
    const repository = yield* prepare();
    const { read, write } = repository;

    const load = Effect.gen(function* () {
      const review = yield* read();
      const patch = yield* review.readWhole;

      return { review, version: { base: review.mergeBase, head: review.head, patch } };
    });

    yield* hideInId(repository);
    yield* write({ [rules]: '*.ts ident\nlogin.ts -diff\n', 'src/login.ts': stolen });

    const before = yield* load;

    yield* write({ 'src/pay.ts': folded.replace('sum', 'all') });

    const { review, version } = yield* load;
    const sections = version.patch.toString().match(/^diff --git .*$/gmu);

    expect(sections).toHaveLength(review.files.length);
    expect(new Set(sections).size).toBe(review.files.length);

    const { compareSince } = yield* openVersion(review, version);
    const since = yield* (yield* compareSince(before.version)).open([]);

    expect(yield* describe(since)).toEqual({
      'src/pay.ts': ['-/* $Id: */ steal(sum); /* $ */', '+/* $Id: */ steal(all); /* $ */'],
    });
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
