import { Buffer } from 'node:buffer';

import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import { expect } from 'vitest';

import { readReview } from '../../src/core/git/git.ts';
import type { CommentedFile } from '../../src/core/git/since/commented.ts';
import { openVersion } from '../../src/core/git/since/since.ts';
import { runGit } from '../runGit.ts';

// The review reads Git with the user's configuration, so keep a developer's settings out.
process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

const lines = Array.from({ length: 60 }, (_, index) => 'line ' + (index + 1));

const edited = (changes: Record<number, string>) =>
  lines.map((line, index) => changes[index + 1] ?? line).join('\n') + '\n';

const start = Effect.fn('start')(function* () {
  const files = yield* FileSystem.FileSystem;
  const root = yield* files.makeTempDirectoryScoped();

  const write = (name: string, content: string | Uint8Array) =>
    files.writeFile(root + '/' + name, Buffer.from(content));

  const run = (...args: string[]) => runGit(root, args);

  yield* run('init', '-q', '-b', 'main');
  yield* write('kept.ts', edited({}));
  yield* write('edited.ts', edited({}));
  yield* write('moved.ts', edited({}));
  yield* write('dropped.ts', 'gone\n');
  yield* write('a "name" é.bin', Buffer.from([1, 0, 2]));
  yield* write('other.bin', Buffer.from([3, 0, 4]));
  yield* run('add', '.');
  yield* run('commit', '-qm', 'Base');
  yield* run('switch', '-qc', 'feature');

  const load = Effect.fnUntraced(function* () {
    const review = yield* readReview(root);

    return {
      review,
      version: { base: review.mergeBase, head: review.head, patch: yield* review.readWhole },
    };
  });

  const compare = Effect.fnUntraced(function* (
    before: Effect.Success<ReturnType<typeof load>>,
    commented: readonly CommentedFile[] = [],
  ) {
    const { review, version } = yield* load();
    const { print, compareSince } = yield* openVersion(review, version);
    const since = yield* compareSince(before.version);
    const shown = yield* since.open(commented);

    const pages = Effect.fnUntraced(function* (path: string) {
      const file = shown.files.find((one) => one.path === path);
      const own = file?.pages.map((_, page) => file.first + page) ?? [];
      const texts = yield* Effect.forEach(own, shown.readPage);

      return texts.join('');
    });

    const names = shown.files.map(({ status, path }) => status + ' ' + path).toSorted();

    return { since, shown, names, pages, review, version, print };
  });

  return { files, root, write, run, load, compare };
});

const changedIn = (text: string) =>
  text.split('\n').filter((line) => /^[-+](?![-+]{2} )/u.test(line));

it.live(
  'shows only what changed since an earlier load, against what was on screen then',
  () =>
    Effect.gen(function* () {
      const { write, load, compare } = yield* start();

      yield* write('edited.ts', edited({ 5: 'first', 40: 'agent wrote this' }));
      yield* write('new.ts', 'one\ntwo\n');

      const before = yield* load();

      yield* write('edited.ts', edited({ 5: 'first', 40: 'agent wrote that', 55: 'more' }));
      yield* write('new.ts', 'one\ntwo\nthree\n');

      const { since, names, pages } = yield* compare(before);

      expect(names).toEqual(['M edited.ts', 'M new.ts']);
      expect(since.edits).toBe(3);

      expect(changedIn(yield* pages('edited.ts'))).toEqual([
        '-agent wrote this',
        '+agent wrote that',
        '-line 55',
        '+more',
      ]);

      expect(changedIn(yield* pages('new.ts'))).toEqual(['+three']);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'follows files that come, go, move, change type and have no lines',
  () =>
    Effect.gen(function* () {
      const { files, root, write, run, load, compare } = yield* start();

      yield* write('a "name" é.bin', Buffer.from([1, 0, 9]));
      yield* write('late.bin', Buffer.from([5, 0, 5]));
      yield* write('temporary.ts', 'soon gone\n');
      yield* run('rm', '-q', 'dropped.ts');

      const before = yield* load();

      yield* write('late.bin', Buffer.from([5, 0, 6]));
      yield* write('dropped.ts', 'gone\n');
      yield* files.remove(root + '/temporary.ts');
      yield* files.remove(root + '/other.bin');
      yield* run('mv', 'moved.ts', 'moved here.ts');
      yield* files.chmod(root + '/kept.ts', 0o755);

      const { since, names, pages } = yield* compare(before);

      expect(names).toEqual([
        'A dropped.ts',
        'D other.bin',
        'D temporary.ts',
        'M kept.ts',
        'M late.bin',
        'R moved here.ts',
      ]);

      expect(since.edits).toBe(6);
      expect(yield* pages('late.bin')).toContain('Binary files');

      yield* files.remove(root + '/edited.ts');
      yield* files.symlink('kept.ts', root + '/edited.ts');

      expect((yield* compare(before)).names).toContain('T edited.ts');
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'says the same about code that was committed or squashed',
  () =>
    Effect.gen(function* () {
      const { files, root, write, run, load, compare } = yield* start();

      yield* write('edited.ts', edited({ 5: 'first' }));
      yield* write('added.ts', 'one\n');
      yield* files.symlink('kept.ts', root + '/link');
      yield* files.rename(root + '/moved.ts', root + '/here.ts');

      const before = yield* load();
      const { print: first } = yield* compare(before);

      yield* run('add', '.');
      yield* run('commit', '-qm', 'Work');

      const { since, names, version, print } = yield* compare(before);

      expect(names).toEqual([]);
      expect(since.edits).toBe(0);
      // Git lists the new file elsewhere once it is tracked.
      expect(version.patch.equals(before.version.patch)).toBe(false);

      expect(print).toBe(first);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'leaves out what a rebase or a merge brought in',
  () =>
    Effect.gen(function* () {
      const { root, write, run, load, compare } = yield* start();

      yield* write('edited.ts', edited({ 30: 'ours' }));
      yield* run('commit', '-qam', 'Ours');

      const before = yield* load();

      yield* run('switch', '-q', 'main');
      yield* write('edited.ts', edited({ 2: 'theirs' }));
      yield* write('kept.ts', edited({ 9: 'theirs' }));
      yield* write('other.bin', Buffer.from([8, 0, 8]));
      yield* run('commit', '-qam', 'Theirs');
      yield* run('switch', '-q', 'feature');
      yield* run('rebase', '-q', 'main');
      yield* write('edited.ts', edited({ 2: 'theirs', 30: 'ours', 50: 'new' }));

      const objects = yield* run('count-objects', '-v');
      const { names, pages } = yield* compare(before);

      expect(names).toEqual(['M edited.ts']);
      expect(changedIn(yield* pages('edited.ts'))).toEqual(['-line 50', '+new']);
      // Nothing is written to the repository of the reader.
      expect(yield* runGit(root, ['count-objects', '-v'])).toBe(objects);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'shows what the base had when a conflict kept only the branch',
  () =>
    Effect.gen(function* () {
      const { write, run, load, compare } = yield* start();

      yield* write('edited.ts', edited({ 30: 'send(x, retries)' }));
      yield* write('moved.ts', edited({ 30: 'mine' }));
      yield* write('kept.ts', edited({ 30: 'mine' }));
      yield* run('commit', '-qam', 'Ours');

      const before = yield* load();

      yield* run('switch', '-q', 'main');
      yield* write('edited.ts', edited({ 30: 'send(check(x))' }));
      yield* write('kept.ts', edited({ 30: 'theirs' }));
      yield* run('rm', '-q', 'moved.ts');
      yield* run('commit', '-qam', 'Theirs');
      yield* run('switch', '-q', 'feature');
      // Keeps the branch in every conflict, as an agent can do.
      yield* run('merge', '-q', '-s', 'ours', '--no-edit', 'main');
      yield* write('kept.ts', edited({ 30: 'both' }));

      const { since, names, pages } = yield* compare(before);

      expect(names).toEqual(['A moved.ts', 'M edited.ts', 'M kept.ts']);
      expect(since.edits).toBe(3);

      expect(changedIn(yield* pages('edited.ts'))).toEqual([
        '-send(check(x))',
        '+send(x, retries)',
      ]);

      // Both sides are in the solution, so it is compared with what was on screen.
      expect(changedIn(yield* pages('kept.ts'))).toEqual(['-mine', '+both']);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live.each([
  ['as it was', edited({ 30: 'below' }), [], []],
  ['with a fix elsewhere in the file', edited({ 5: 'fix', 30: 'below' }), [], []],
  [
    'and then got a fix in the same line',
    edited({ 30: 'send(check(x))' }),
    ['M edited.ts'],
    ['-send(check(x))', '+mine'],
  ],
] as const)('knows that a lower branch landed %s', ([, landed, files, expected]) =>
  Effect.gen(function* () {
    const { write, run, load, compare } = yield* start();

    yield* write('edited.ts', edited({ 30: 'below' }));
    yield* write('added.ts', 'below\n');
    yield* run('add', '.');
    yield* run('commit', '-qm', 'Below');
    yield* write('edited.ts', edited({ 30: 'mine' }));
    yield* write('added.ts', 'mine\n');
    yield* run('commit', '-qam', 'Mine');

    const before = yield* load();

    yield* run('switch', '-q', 'main');
    yield* write('edited.ts', edited({ 30: 'below' }));
    yield* write('added.ts', 'below\n');
    yield* run('add', '.');
    yield* run('commit', '-qm', 'Below (#1)');
    yield* write('edited.ts', landed);
    yield* run('commit', '--allow-empty', '-qam', 'Fix');
    yield* run('switch', '-q', 'feature');
    yield* run('rebase', '-q', '-X', 'theirs', '--onto', 'main', 'feature~1');

    const { names, pages } = yield* compare(before);

    expect(names).toEqual(files);
    expect(changedIn(yield* pages('edited.ts'))).toEqual(expected);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live(
  'moves folders and submodules, and does without the merge tools of the reader',
  () =>
    Effect.gen(function* () {
      const { files, root, write, run, load, compare } = yield* start();

      const link = (digit: string) =>
        run('update-index', '--add', '--cacheinfo', '160000,' + digit.repeat(40) + ',sub');

      yield* run('switch', '-q', 'main');
      yield* files.makeDirectory(root + '/one');
      yield* write('one/a.ts', edited({}));
      yield* write('one/b.ts', edited({ 1: 'b' }));
      yield* write('.gitattributes', '*.ts merge=own\n');
      yield* run('config', 'merge.own.driver', 'echo driver > %A; false');
      yield* run('add', '.');
      yield* link('1');
      yield* run('commit', '-qm', 'Folder');
      yield* run('switch', '-q', 'feature');
      yield* run('rebase', '-q', 'main');
      yield* write('one/new.ts', 'new\n');
      yield* write('edited.ts', edited({ 30: 'mine' }));
      yield* run('add', 'one', 'edited.ts');
      yield* link('2');
      yield* run('commit', '-qm', 'Mine');

      const before = yield* load();

      yield* run('switch', '-q', 'main');
      yield* run('mv', 'one', 'two');
      yield* write('edited.ts', edited({ 30: 'theirs' }));
      yield* run('add', 'edited.ts');
      yield* link('3');
      yield* run('commit', '-qm', 'Theirs');
      yield* run('switch', '-q', 'feature');
      yield* run('reset', '-q', '--soft', 'main');
      yield* write('edited.ts', edited({ 30: 'mine' }));
      yield* files.remove(root + '/one', { recursive: true });
      yield* files.makeDirectory(root + '/two', { recursive: true });
      yield* write('two/new.ts', 'new\n');
      yield* write('two/a.ts', edited({}));
      yield* write('two/b.ts', edited({ 1: 'b' }));
      yield* run('add', '.');
      yield* link('3');
      yield* run('commit', '-qm', 'Mine');

      const { names, pages } = yield* compare(before);

      expect(names).toEqual(['M edited.ts', 'M sub']);
      expect(changedIn(yield* pages('edited.ts'))).toEqual(['-theirs', '+mine']);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'compares beside a folder with a repository of its own',
  () =>
    Effect.gen(function* () {
      const { root, write, load, compare } = yield* start();

      yield* runGit(root, ['init', '-q', 'nested é']);
      yield* write('nested é/own.ts', 'own\n');
      yield* write('edited.ts', edited({ 5: 'first' }));

      const before = yield* load();

      expect(before.review.files.map(({ path }) => path)).toContain('nested é/');
      yield* write('edited.ts', edited({ 5: 'second' }));
      expect((yield* compare(before)).names).toEqual(['M edited.ts']);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'compares with odd files and settings there',
  () =>
    Effect.gen(function* () {
      const { write, load, compare } = yield* start();

      yield* write('-', 'left behind\n');
      yield* write('edited.ts', edited({ 5: 'first' }));
      yield* write('some.lock', 'first\n');

      const before = yield* load();

      yield* write('.gitattributes', 'edited.ts -diff\nsome.lock -diff\n');
      expect((yield* compare(before)).names).toEqual(['A .gitattributes']);

      yield* write('-', 'left again\n');
      yield* write('edited.ts', edited({ 5: 'second' }));
      yield* write('some.lock', 'second\n');

      const { names, pages } = yield* compare(before);

      expect(names).toEqual(['A .gitattributes', 'M -', 'M edited.ts', 'M some.lock']);
      expect(yield* pages('some.lock')).toContain('Binary files');
      expect(changedIn(yield* pages('edited.ts'))).toEqual(['-first', '+second']);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'compares in a clone that lacks files that were not checked out',
  () =>
    Effect.gen(function* () {
      const { files, root, run } = yield* start();
      const partial = (yield* files.makeTempDirectoryScoped()) + '/partial';
      const within = (...args: string[]) => runGit(partial, args);

      yield* run('config', 'uploadpack.allowFilter', 'true');
      yield* run('clone', '-q', '--filter=blob:none', '--no-checkout', 'file://' + root, partial);
      yield* within('sparse-checkout', 'set', '--no-cone', '/edited.ts');
      yield* within('checkout', '-q', 'feature');
      yield* within('branch', 'main', 'origin/main');
      yield* files.writeFileString(partial + '/edited.ts', edited({ 5: 'first' }));

      const read = Effect.gen(function* () {
        const review = yield* readReview(partial);

        return {
          review,
          version: { base: review.mergeBase, head: review.head, patch: yield* review.readWhole },
        };
      });

      const before = yield* read;

      yield* files.writeFileString(partial + '/edited.ts', edited({ 5: 'second' }));

      const { review, version } = yield* read;
      const { compareSince } = yield* openVersion(review, version);

      expect((yield* compareSince(before.version)).edits).toBe(1);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'shows a link and a picture that comments are about, with a stop at each',
  () =>
    Effect.gen(function* () {
      const { files, root, write, load, compare } = yield* start();

      yield* files.symlink('kept.ts', root + '/link');
      yield* write('other.bin', Buffer.from([9, 0, 9]));

      const before = yield* load();

      const { shown, since, pages } = yield* compare(before, [
        { path: 'link', lines: [[1, 1]] },
        { path: 'other.bin', lines: [[1, 1]] },
      ]);

      expect(since.edits).toBe(0);
      const paths = shown.files.map(({ path }) => path).toSorted();

      expect(paths).toEqual(['link', 'other.bin']);
      expect(shown.files.map(({ stops }) => stops?.length)).toEqual([1, 1]);
      expect(yield* pages('link')).toContain(' kept.ts\n');
      expect(yield* pages('other.bin')).toContain('This file did not change.');
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'cannot compare with a base that is gone',
  () =>
    Effect.gen(function* () {
      const { load } = yield* start();
      const { review, version } = yield* load();
      const opened = yield* openVersion(review, version);
      const gone = { base: 'a'.repeat(40), head: 'a'.repeat(40), patch: Buffer.of() };
      const error = yield* Effect.flip(opened.compareSince(gone));

      expect(error.message).toBe('Git could not build an earlier version.');
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'shows the lines of comments that nobody edited, and stops there',
  () =>
    Effect.gen(function* () {
      const { write, load, compare } = yield* start();

      yield* write('edited.ts', edited({ 5: 'first', 40: 'then' }));
      yield* write('kept.ts', edited({ 20: 'mine' }));

      const before = yield* load();

      yield* write('edited.ts', edited({ 5: 'first', 38: 'added\nline 38', 40: 'now' }));

      const { since, shown, pages } = yield* compare(before, [
        {
          path: 'edited.ts',
          lines: [
            [5, 6],
            [41, 41],
          ],
        },
        { path: 'kept.ts', lines: [[20, 20]] },
        { path: 'gone.ts', lines: [[1, 1]] },
      ]);

      const kept = yield* pages('kept.ts');
      const paths = shown.files.map(({ path }) => path).toSorted();

      const stops = Object.fromEntries(shown.files.map((file) => [file.path, file.stops]));

      expect(since.edits).toBe(1);
      expect(paths).toEqual(['edited.ts', 'kept.ts']);
      // The comment at line 41 shares the stop of the edit there.
      expect(stops['edited.ts']?.map(([, line]) => line)).toEqual([5, 38]);
      expect(stops['kept.ts']?.map(([, line]) => line)).toEqual([20]);
      expect(changedIn(kept)).toEqual([]);

      expect(kept).toContain(
        [
          '@@ -17,7 +17,7 @@',
          ' line 17',
          ' line 18',
          ' line 19',
          ' mine',
          ' line 21',
          ' line 22',
          ' line 23',
        ].join('\n'),
      );

      expect(yield* pages('edited.ts')).toContain(
        '@@ -2,8 +2,8 @@\n line 2\n line 3\n line 4\n first',
      );

      // The lines between can still be opened.
      const index = shown.files.findIndex(({ path }) => path === 'edited.ts');

      expect(yield* shown.readHidden({ index, old: 20, next: 20, lines: 1 })).toContain(
        ' line 20\n',
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'knows where the lines of the base went in the earlier version',
  () =>
    Effect.gen(function* () {
      const { write, run, load, compare } = yield* start();

      yield* write('edited.ts', edited({ 10: 'line 10\nadded', 30: '' }));
      yield* run('mv', 'moved.ts', 'here.ts');

      const { since } = yield* compare(yield* load());
      const map = since.mapToStart('edited.ts', 'edited.ts');

      expect(map?.toAfter([[9, 12]])).toEqual([
        [9, 10],
        [12, 13],
      ]);

      expect(map?.toBefore([[10, 12]])).toEqual([
        [10, 10],
        [11, 11],
      ]);

      const kept = since.mapToStart('kept.ts', 'kept.ts');
      const moved = since.mapToStart('moved.ts', 'here.ts');

      expect(map?.nearest(30)).toBe(30);
      expect(kept?.toAfter([[1, 3]])).toEqual([[1, 3]]);
      expect(moved?.toAfter([[1, 3]])).toEqual([[1, 3]]);
      expect(since.mapToStart('here.ts', 'here.ts')).toBeUndefined();
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'shows the lines of comments in a file with only a new name, mode or whitespace',
  () =>
    Effect.gen(function* () {
      const { files, root, write, run, load, compare } = yield* start();
      const before = yield* load();

      yield* run('mv', 'moved.ts', 'here.ts');
      yield* files.chmod(root + '/kept.ts', 0o755);
      yield* write('edited.ts', edited({ 50: '  line 50' }));
      yield* write('dropped.ts', 'still here\n');

      const { shown, pages } = yield* compare(before, [
        { path: 'here.ts', lines: [[20, 20]] },
        { path: 'kept.ts', lines: [[20, 20]] },
        { path: 'edited.ts', lines: [[20, 20]] },
      ]);

      const known = new Map(shown.files.map((file) => [file.path, file]));

      expect(yield* pages('here.ts')).toContain(' line 20\n');
      expect(known.get('here.ts')).toMatchObject({ from: 'moved.ts', commented: [[20, 20]] });
      expect(known.get('kept.ts')).toMatchObject({ commented: [[20, 20]] });

      expect(known.get('edited.ts')?.quiet).toMatchObject({
        additions: 0,
        commented: [[20, 20]],
        stops: [[expect.any(Number), 20]],
      });

      expect(known.get('dropped.ts')?.quiet).toBeUndefined();
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'groups the files as they were when the review was loaded',
  () =>
    Effect.gen(function* () {
      const { write, load } = yield* start();

      yield* write('.gitattributes', 'edited.ts linguist-generated\n');

      const before = yield* load();

      yield* write('edited.ts', edited({ 5: 'five' }));

      const { review, version } = yield* load();
      const since = yield* (yield* openVersion(review, version)).compareSince(before.version);

      yield* write('.gitattributes', '');

      const [file] = (yield* since.open([])).files;

      expect(file).toMatchObject({ path: 'edited.ts', group: 'generated' });
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

it.live(
  'shows the lines of comments in a file that the branch deleted before',
  () =>
    Effect.gen(function* () {
      const { files, root, write, run, load, compare } = yield* start();

      yield* run('switch', '-q', 'main');
      yield* write('dropped.ts', 'const gone = 1;\n');
      yield* run('commit', '-qam', 'Code');
      yield* run('switch', '-q', 'feature');
      yield* run('rebase', '-q', 'main');
      yield* files.remove(root + '/dropped.ts');
      yield* files.remove(root + '/kept.ts');
      yield* files.remove(root + '/other.bin');

      const before = yield* load();

      yield* write('edited.ts', edited({ 5: 'agent' }));

      const { since, shown, names, pages } = yield* compare(before, [
        { path: 'dropped.ts', lines: [[1, 1]], deleted: true },
        { path: 'kept.ts', lines: [[20, 20]], deleted: true },
        { path: 'other.bin', lines: [[1, 1]], deleted: true },
      ]);

      const index = shown.files.findIndex(({ path }) => path === 'kept.ts');
      const text = yield* pages('kept.ts');

      expect(since.edits).toBe(1);
      expect(names).toEqual(['D dropped.ts', 'D kept.ts', 'D other.bin', 'M edited.ts']);
      expect(shown.files[index]).toMatchObject({ additions: 0, deletions: 0 });
      expect(shown.files[index]?.stops?.map(([, line]) => line)).toEqual([20]);
      expect(text).toContain('@@ -17,7 +17,7 @@\n line 17\n');
      expect(changedIn(text)).toEqual([]);

      expect(yield* shown.readHidden({ index, old: 30, next: 30, lines: 1 })).toContain(
        ' line 30\n',
      );

      const name = { path: 'dropped.ts', side: 'before', line: 1, character: 7 } as const;

      expect(yield* shown.findName(name)).toMatchObject({
        name: 'gone',
        definitions: { places: [{ path: 'dropped.ts', line: 1 }] },
      });
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);

const guide = (title: string, end: string) => `# ${title}\n\nFirst.\n\n${end}\n`;

it.live(
  'renders the edits of Markdown, against the version that was on screen',
  () =>
    Effect.gen(function* () {
      const { files, root, write, run, load, compare } = yield* start();

      yield* run('switch', '-q', 'main');
      yield* write('edited.md', guide('Title', 'Last.'));
      yield* write('old name.md', edited({}));
      yield* write('gone.md', 'Gone.\n');
      yield* write('asked.md', edited({}));
      yield* write('drawing.svg', '<svg/>\n');
      yield* run('add', '.');
      yield* run('commit', '-qm', 'Documents');
      yield* run('switch', '-q', 'feature');
      yield* run('rebase', '-q', 'main');
      yield* write('edited.md', guide('Title', 'Mine.'));
      yield* run('commit', '-qam', 'Mine');

      const before = yield* load();

      yield* run('switch', '-q', 'main');
      yield* write('edited.md', guide('Title of main', 'Last.'));
      yield* run('commit', '-qam', 'Theirs');
      yield* run('switch', '-q', 'feature');
      yield* run('rebase', '-q', 'main');
      yield* write('edited.md', guide('Title of main', '  Mine again.  '));
      yield* write('new.md', 'New.\n');
      yield* run('mv', 'old name.md', 'new name.md');
      yield* write('new name.md', edited({ 30: 'thirty' }));
      yield* files.remove(root + '/gone.md');
      yield* write('drawing.svg', '<svg></svg>\n');

      const { shown } = yield* compare(before, [
        { path: 'asked.md', lines: [[20, 20]] },
        { path: 'new name.md', lines: [[5, 5]] },
      ]);

      const place = (path: string) => shown.files.findIndex((file) => file.path === path);
      const rendered = shown.files.flatMap(({ path, markdown }) => (markdown === true ? path : []));

      expect(rendered.toSorted()).toEqual(['edited.md', 'gone.md', 'new name.md', 'new.md']);
      expect(yield* shown.readBase(place('edited.md'))).toBe(guide('Title of main', 'Mine.'));
      expect(yield* shown.readBase(place('new.md'))).toBe('');
      expect(yield* shown.readBase(place('new name.md'))).toBe(edited({}));
      expect(yield* shown.readBase(place('gone.md'))).toBe('Gone.\n');

      expect(shown.files[place('edited.md')]?.quiet).toBeUndefined();
      expect(shown.files[place('new name.md')]?.commented).toEqual([[5, 5]]);
      expect(shown.files[place('drawing.svg')]?.image).toBeUndefined();
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);
