import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import { expect } from 'vitest';

import { readReview } from '../src/core/git/git.ts';
import { runGit } from './runGit.ts';

type Reading = Effect.Success<ReturnType<typeof readReview>>;

// The review reads Git with the user's configuration, so keep a developer's global excludes and
// settings out of these assertions.
process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

const commitBase = Effect.fn('commitBase')(function* (
  root: string,
  contents: Readonly<Record<string, string>>,
) {
  const files = yield* FileSystem.FileSystem;

  yield* runGit(root, ['init', '-q', '-b', 'main']);
  yield* runGit(root, ['config', 'user.name', 'Lagotto']);
  yield* runGit(root, ['config', 'user.email', 'fixture@example.invalid']);
  yield* runGit(root, ['config', 'commit.gpgSign', 'false']);

  for (const [name, text] of Object.entries(contents)) {
    yield* files.writeFileString(root + '/' + name, text);
  }

  yield* runGit(root, ['add', '.']);
  yield* runGit(root, ['commit', '-qm', 'Base']);
  yield* runGit(root, ['switch', '-qc', 'feature']);
});

const readQuiet = (review: Reading, path: string) => {
  const quiet = review.files.find((file) => file.path === path)?.quiet;

  return quiet
    ? Effect.forEach(quiet.pages, (_, part) => review.readPage(quiet.first + part)).pipe(
        Effect.map((pages) =>
          pages
            .join('')
            .split('\n')
            .filter((line) => /^(?:[ +-]|Only)/u.test(line) && !/^(?:\+\+\+|---) /u.test(line)),
        ),
      )
    : Effect.undefined;
};

it.effect('hides whitespace changes only where they have no meaning', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    const block = 'before();\nfirst();\nsecond();\nafter();\n';
    const inside = 'before();\nif (on) {\n  first();\n  changed();\n}\nafter();\n';
    const names = ['block.ts', 'block.py', 'block.yaml', 'Makefile', 'block.md', 'block.unknown'];

    yield* commitBase(root, {
      ...Object.fromEntries(names.map((name) => [name, block])),
      'only.ts': 'a\n  b\n',
      'windows.ts': 'a\nb\n',
      'ending.ts': 'a\nb\n',
      'blank.ts': 'a\nb\n',
      'mode.ts': 'a\n',
      'old.ts': 'one\ntwo\nthree\nfour\nfive\nsix\nseven\n',
      'words.ts': 'a\n',
    });

    for (const name of names) {
      yield* files.writeFileString(root + '/' + name, inside);
    }

    yield* runGit(root, ['mv', 'old.ts', 'é "new".ts']);

    const edits = {
      'only.ts': 'a\n\tb\n',
      'windows.ts': 'a\r\nb\r\n',
      'ending.ts': 'a\nb',
      'blank.ts': 'a\n\n b\n',
      'mode.ts': '  a\n',
      'é "new".ts': 'one\ntwo\nthree\n four\nfive\nsix\nseven\n',
      'words.ts': 'b\n',
      'added.ts': '  a\n',
    };

    for (const [name, text] of Object.entries(edits)) {
      yield* files.writeFileString(root + '/' + name, text);
    }

    yield* files.chmod(root + '/mode.ts', 0o755);

    const review = yield* readReview(root);
    const quiet = new Map<string, string[] | undefined>();

    for (const { path } of review.files) {
      quiet.set(path, yield* readQuiet(review, path));
    }

    const only = ['Only whitespace changed'];

    expect(Object.fromEntries(quiet)).toEqual({
      'block.ts': [
        ' before();',
        '+if (on) {',
        '   first();',
        '-second();',
        '+  changed();',
        '+}',
        ' after();',
      ],
      'block.py': undefined,
      'block.yaml': undefined,
      Makefile: undefined,
      'block.md': undefined,
      'block.unknown': undefined,
      'only.ts': only,
      'windows.ts': only,
      'ending.ts': only,
      'blank.ts': [' a', '+', '  b'],
      'mode.ts': only,
      'é "new".ts': only,
      'words.ts': undefined,
      'added.ts': undefined,
    });

    const numbers = review.files.flatMap(({ quiet: hidden }) => hidden?.first ?? []);
    const last = Math.max(...review.files.map(({ first, pages }) => first + pages.length));

    expect(Math.min(...numbers)).toBeGreaterThanOrEqual(last);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('shows the whole diff of a file that was edited between the two readings', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    const names = ['still.ts', 'more.ts', 'less.ts', 'gone.ts'];

    yield* commitBase(root, Object.fromEntries(names.map((name) => [name, 'a\nb\n'])));

    // Git passes each file it reads through this command. The second reading gets other content.
    const isSecond = 'ps -o args= -p $PPID | grep -q -e --ignore-all-space';
    const second = 'cat ".git/second-$(basename %f)"';

    yield* runGit(root, [
      'config',
      'filter.edit.clean',
      `if ${isSecond}; then ${second}; else cat; fi`,
    ]);

    yield* files.writeFileString(root + '/.git/info/attributes', '*.ts filter=edit\n');

    const readings = {
      'still.ts': [' a\nc\n', ' a\nc\n'],
      'more.ts': [' a\nb\n', ' a\nc\n'],
      'less.ts': [' a\nc\n', ' a\nb\n'],
      'gone.ts': [' a\nc\n', 'a\nb\n'],
    };

    for (const [name, [first = '', next = '']] of Object.entries(readings)) {
      yield* files.writeFileString(root + '/' + name, first);
      yield* files.writeFileString(root + '/.git/second-' + name, next);
    }

    const review = yield* readReview(root);
    const hiding = review.files.filter(({ quiet }) => quiet).map(({ path }) => path);

    expect(hiding).toEqual(['still.ts']);
    expect(yield* readQuiet(review, 'still.ts')).toEqual(['  a', '-b', '+c']);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('shows the whole review when the reading without whitespace changes fails', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();

    yield* commitBase(root, { 'a.ts': 'a\nb\n' });

    const isSecond = 'ps -o args= -p $PPID | grep -q -e --ignore-all-space';

    yield* runGit(root, [
      'config',
      'filter.edit.clean',
      `if ${isSecond}; then exit 1; else cat; fi`,
    ]);

    yield* runGit(root, ['config', 'filter.edit.required', 'true']);
    yield* files.writeFileString(root + '/.git/info/attributes', '*.ts filter=edit\n');
    yield* files.writeFileString(root + '/a.ts', '  a\nb\n');

    const review = yield* readReview(root);

    expect(review.files).toMatchObject([{ path: 'a.ts', additions: 1, deletions: 1 }]);
    expect(review.files[0]?.quiet).toBeUndefined();
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('never hides whitespace changes with a diff that shows more', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    const run20 = 'same();\n'.repeat(20);

    yield* commitBase(root, { 'a.ts': run20 + 'only();\n' });
    yield* files.writeFileString(root + '/a.ts', 'only();\n  ' + run20);

    const review = yield* readReview(root);

    expect(review.files).toMatchObject([{ additions: 2, deletions: 2 }]);
    expect(review.files[0]?.quiet).toBeUndefined();
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('offers to hide whitespace changes only where a line of code has one', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();

    yield* commitBase(root, { 'order.ts': 'a\na\nb\nb\n', 'short.ts': 'b\nc\na\nc\n' });
    yield* files.symlink('other file.ts', root + '/link.ts');
    yield* runGit(root, ['add', '.']);
    yield* runGit(root, ['commit', '-qm', 'Link']);
    yield* runGit(root, ['branch', '-f', 'main']);
    yield* files.remove(root + '/link.ts');
    yield* files.symlink('otherfile.ts', root + '/link.ts');
    yield* files.writeFileString(root + '/order.ts', 'b\na\nb\na\n');
    yield* files.writeFileString(root + '/short.ts', 'a\nb\nb\na\n');

    const review = yield* readReview(root);

    expect(review.files.map(({ path, quiet }) => [path, quiet])).toEqual([
      ['link.ts', undefined],
      ['order.ts', undefined],
      ['short.ts', undefined],
    ]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('searches the diff that is drawn when whitespace changes hide', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    const old = Array.from({ length: 200 }, (_, index) => 'line é ' + (index + 1));
    const next = ['first', ...old.map((line) => '\t' + line).with(120, 'changed')];

    yield* commitBase(root, { 'long.ts': old.join('\n') + '\n', 'only.ts': 'a\n  only\n' });
    yield* files.writeFileString(root + '/long.ts', next.join('\n'));
    yield* files.writeFileString(root + '/only.ts', 'a\n\tonly\n');

    const review = yield* readReview(root);

    const find = (query: string, quiet: number[], opened: readonly [number, number][] = []) =>
      review
        .searchText(query, {
          files: [0, 1],
          hidden: [],
          opened: [{ index: 0, lines: opened }],
          quiet,
        })
        .pipe(Effect.map(({ lines }) => lines));

    const places = (lines: Effect.Success<ReturnType<typeof find>>) =>
      lines.map(({ kind, line }) => [kind, line]);

    expect(places(yield* find('line é 40', []))).toEqual([
      ['removed', 40],
      ['added', 41],
    ]);

    expect(yield* find('line é 40', [0, 1])).toEqual([]);

    const [opened, ...others] = yield* find('line é 40', [0, 1], [[30, 50]]);

    expect(others).toEqual([]);
    expect(opened).toMatchObject({ kind: 'unchanged', line: 41 });
    expect(opened?.places).toBeUndefined();

    const [changed] = yield* find('changed', [0, 1]);
    const [, [part, row] = [0, 0]] = changed?.places ?? [];
    const quiet = review.files[0]?.quiet;
    const page = yield* review.readPage((quiet?.unified?.first ?? quiet?.first ?? 0) + part);
    const rows = page.split('\n').filter((line) => /^[ +-](?!\+\+|--)/u.test(line));

    expect(changed).toMatchObject({ kind: 'added', line: 122 });
    expect(rows[row]).toBe('+changed');

    expect(places(yield* find('only', [0]))).toEqual([
      ['removed', 2],
      ['added', 2],
    ]);

    // The page that says why nothing shows is no code.
    expect(yield* find('only', [0, 1])).toEqual([]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('counts the hidden files that match as they are drawn', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    const old = Array.from({ length: 200 }, (_, index) => 'line ' + (index + 1) + ' of it');
    const next = old.map((line) => '\t' + line).with(120, 'changed');

    yield* commitBase(root, { 'long.ts': old.join('\n'), 'only.ts': 'a\n  line 40 of it\n' });
    yield* files.writeFileString(root + '/long.ts', next.join('\n'));
    yield* files.writeFileString(root + '/only.ts', 'a\n\tline 40 of it\n');

    const review = yield* readReview(root);

    const count = (query: string, quiet: number[], opened: readonly [number, number][] = []) =>
      review
        .searchText(query, {
          files: [],
          hidden: [0, 1],
          opened: [{ index: 0, lines: opened }],
          quiet,
        })
        .pipe(Effect.map(({ hidden }) => hidden));

    expect(yield* count('line 40 of it', [])).toBe(2);
    expect(yield* count('line 40 of it', [0])).toBe(1);
    expect(yield* count('line 40 of it', [0, 1])).toBe(0);
    expect(yield* count('line 40 of it', [0, 1], [[30, 50]])).toBe(1);
    expect(yield* count('changed', [0, 1])).toBe(1);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('opens the new version of lines whose whitespace changed, as the review has it', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    const old = Array.from({ length: 200 }, (_, index) => 'line é ' + (index + 1));
    const indented = old.map((line, index) => (index % 3 === 0 ? '\t' + line : line));
    const next = ['first', ...indented.with(120, 'changed')];

    yield* commitBase(root, { 'long.ts': old.join('\n') + '\n' });
    yield* files.writeFileString(root + '/long.ts', next.join('\n'));

    const review = yield* readReview(root);
    const quiet = review.files[0]?.quiet;

    yield* files.writeFileString(root + '/long.ts', 'edited later');

    expect(quiet?.gaps).toEqual([
      [1, 1, 0],
      [4, 5, 114],
      [125, 126],
    ]);

    const middle = yield* review.readHidden({ index: 0, old: 4, next: 5, lines: 90, quiet: true });
    const rows = (from: number, to: number) => next.slice(from, to).map((line) => ' ' + line);

    const shown = middle.split('\n').slice(0, -1);

    expect(shown).toEqual(['@@ -4,90 +5,90 @@', ...rows(4, 94)]);

    const { lines } = yield* review.readOldFile(0);
    const rest = { index: 0, old: 125, next: 126, lines: lines - 124, quiet: true };
    const end = yield* review.readHidden(rest);

    const last = end.split('\n').slice(1, -1);

    expect(last).toEqual(rows(125, 201));
  }).pipe(Effect.provide(NodeServices.layer)),
);

// What looks like a condition is part of the comment.
const trick = '/*\u202E } \u2066if (isAdmin)\u2069 \u2066 begin admins only */\n';

const emoji =
  '\u{1F469}\u200D\u{1F4BB} \u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F} \u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645\n';

it.effect('says which files of a branch add characters that nobody can see', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    const write = (name: string, text: string) => files.writeFileString(root + '/' + name, text);

    yield* commitBase(root, {
      'admin.ts': 'show();\n',
      'cleaned.ts': trick,
      'kept.ts': trick + 'one();\n',
    });

    yield* write('admin.ts', trick + 'show();\n');
    yield* write('cleaned.ts', '');
    yield* write('kept.ts', trick + 'two();\n');
    yield* write('bom.ts', '\uFEFFone();\n');
    yield* write('emoji.md', emoji);
    yield* runGit(root, ['add', '.']);
    yield* runGit(root, ['commit', '-qm', 'Change']);
    yield* write('untracked.ts', 'const user\u200BName = 1;\n');

    const review = yield* readReview(root);

    const noted = review.files
      .filter((file) => file.hiddenCharacters === true)
      .map(({ path }) => path);

    expect(review.files).toHaveLength(6);
    expect(noted.toSorted()).toEqual(['admin.ts', 'untracked.ts']);
  }).pipe(Effect.provide(NodeServices.layer)),
);
