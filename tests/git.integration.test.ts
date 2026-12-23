import { Buffer } from 'node:buffer';
import { symlink, writeFile } from 'node:fs/promises';

import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem, Stream } from 'effect';
import { ChildProcess } from 'effect/process';
import { expect } from 'vitest';

import { createFixture } from '../scripts/fixture.ts';
import { readReview } from '../src/core/git/git.ts';
import { gitEnvironment } from '../src/core/gitEnvironment.ts';

type Reading = Effect.Success<ReturnType<typeof readReview>>;

// The review reads Git with the user's configuration, so keep a developer's global excludes and
// settings out of these assertions.
process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

const run = Effect.fn('run')(function* (root: string, args: string[]) {
  const child = yield* ChildProcess.make('git', ['-C', root, ...args], gitEnvironment);
  const output = yield* child.stdout.pipe(Stream.decodeText, Stream.mkString);

  const code = yield* child.exitCode;

  if (code !== 0) {
    return yield* Effect.die(new Error('git ' + args.join(' ') + ' exited with ' + code));
  }

  return output.trim();
});

it.effect('reviews the whole branch without staging untracked files', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const before = yield* files.readFile(root + '/.git/index');
    const review = yield* readReview(root);
    expect(review.branch).toBe('feature');

    const paths = review.files.map((file) => file.path).toSorted();
    expect(paths).toEqual(['README.md', 'guide.md', 'long.txt', 'notes draft.txt', 'src/main.ts']);

    const pages = yield* Effect.forEach(review.files, (file) =>
      Effect.forEach(file.pages, (_, i) => review.readPage(file.first + i)),
    );

    const patches = pages.flat().join('\n');
    expect(patches).toContain('+Committed');
    expect(patches).toContain('+Working tree');
    expect(patches).toContain('+Untracked');
    expect(patches).toContain('rename from manual.md');
    expect(patches).toContain('+Line 2000');
    expect(yield* files.readFile(root + '/.git/index')).toEqual(before);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('explains a non-repository', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    expect((yield* Effect.flip(readReview(root))).message).toContain('not a Git repository');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('prefers the remote default over local main and ignores files outside the review', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    yield* run(root, ['update-ref', 'refs/remotes/origin/trunk', 'feature']);
    yield* run(root, ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk']);
    yield* files.writeFileString(root + '/.git/info/exclude', 'notes*\n');
    const review = yield* readReview(root + '/src');
    expect(review.base).toBe('origin/trunk');
    expect(review.files.map((file) => file.path)).toEqual(['guide.md', 'README.md']);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('reports a missing base instead of an empty review', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    yield* run(root, ['update-ref', '-d', 'refs/heads/main']);
    const error = yield* Effect.flip(readReview(root));
    expect(error.message).toContain('No common base found with main');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('keeps both halves of a type change with the right path', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    yield* files.remove(root + '/README.md');
    yield* files.symlink('guide.md', root + '/README.md');
    const review = yield* readReview(root);
    const changed = review.files.find((file) => file.path === 'README.md');
    const renamed = review.files.find((file) => file.path === 'guide.md');

    if (!changed || !renamed) {
      throw new Error('Missing change');
    }

    expect(yield* review.readPage(changed.first)).toContain('-# Example');
    expect(yield* review.readPage(changed.first + 1)).toContain('+guide.md');
    expect(yield* review.readPage(renamed.first)).toContain('rename from manual.md');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('reconstructs both sides across page boundaries without losing Unicode or tabs', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const content = Array.from({ length: 350 }, (_, index) => '🦊\t' + index);
    yield* files.writeFileString(root + '/README.md', content.join('\n'));
    const review = yield* readReview(root);
    const file = review.files.find((item) => item.path === 'README.md');

    if (!file) {
      throw new Error('Missing README');
    }

    const pages = yield* Effect.forEach(file.pages, (_, index) =>
      review.readPage(file.first + index),
    );

    const lines = pages.flatMap((page) =>
      page
        .split('\n')
        .filter((line) => line.startsWith('+🦊'))
        .map((line) => line.slice(1)),
    );

    expect(lines).toEqual(content);
    expect(pages[0]).toContain('-# Example');
    expect(pages.at(-1)).toContain('No newline at end of file');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('shows an untracked directory symlink without following its target', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    yield* files.symlink('src', root + '/link');
    yield* files.writeFileString(root + '/src/null', 'target contents');
    const review = yield* readReview(root);
    const link = review.files.find((file) => file.path === 'link');

    if (!link) {
      throw new Error('Missing directory symlink');
    }

    const patch = yield* review.readPage(link.first);
    expect(patch).toContain('new file mode 120000');
    expect(patch).toContain('+src');
    expect(patch).not.toContain('target contents');
  }).pipe(Effect.provide(NodeServices.layer)),
);

for (const mode of ['log', 'diff']) {
  it.effect('keeps files after a gitlink aligned with diff.submodule=' + mode, () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const root = yield* files.makeTempDirectoryScoped();
      yield* createFixture(root);
      const tip = yield* run(root, ['rev-parse', 'feature']);

      const commands = [
        ['config', 'diff.submodule', mode],
        ['update-index', '--add', '--cacheinfo', '160000,' + tip + ',a-sub'],
      ];

      for (const args of commands) {
        yield* run(root, args);
      }

      yield* files.makeDirectory(root + '/a-sub');
      const review = yield* readReview(root);
      const sub = review.files.find((file) => file.path === 'a-sub');
      const next = review.files.find((file) => file.path === 'long.txt');

      if (!sub || !next) {
        throw new Error('Missing gitlink or later file');
      }

      expect(yield* review.readPage(sub.first)).toContain('Subproject commit');
      expect(yield* review.readPage(next.first)).toContain('+Line 1\n');
    }).pipe(Effect.provide(NodeServices.layer)),
  );
}

it.effect('pairs each diff with its file when Git does not refresh the index', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    yield* files.writeFileString(root + '/A.txt', 'Same\n');
    yield* run(root, ['add', 'A.txt']);
    yield* run(root, ['-c', 'user.name=A', '-c', 'user.email=a@b.invalid', 'commit', '-qm', 'Add']);
    yield* run(root, ['branch', '-f', 'main', 'HEAD']);
    yield* files.writeFileString(root + '/README.md', '# Example\nLater\n');
    yield* run(root, ['config', 'diff.autoRefreshIndex', 'false']);
    yield* files.utimes(root + '/A.txt', 0, 0);

    const review = yield* readReview(root);
    const readme = review.files.find((file) => file.path === 'README.md');

    expect(review.files.map((file) => file.path)).not.toContain('A.txt');
    expect(yield* review.readPage(readme?.first ?? -1)).toContain('+Later');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('lists empty untracked files', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    yield* files.writeFileString(root + '/empty', '');
    const review = yield* readReview(root);
    expect(review.files).toContainEqual(expect.objectContaining({ path: 'empty', status: '?' }));
  }).pipe(Effect.provide(NodeServices.layer)),
);

const readAll = Effect.fn('readAll')(function* (root: string) {
  const review = yield* readReview(root);

  const texts = yield* Effect.forEach(review.files, ({ path, first }) =>
    review.readPage(first).pipe(Effect.map((text) => [path, text] as const)),
  );

  return new Map(texts);
});

// Root can read any file.
it.effect.runIf(process.getuid?.() !== 0)(
  'lists an untracked file without read permission, beside the others',
  () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const root = yield* files.makeTempDirectoryScoped();
      yield* createFixture(root);
      yield* files.writeFileString(root + '/locked.txt', 'Secret\n');
      yield* files.chmod(root + '/locked.txt', 0);

      const texts = yield* readAll(root);

      expect(texts.get('locked.txt')).toContain('This file cannot be read.');
      expect(texts.get('notes draft.txt')).toContain('+Untracked');
    }).pipe(Effect.provide(NodeServices.layer)),
);

// Other platforms refuse such a name.
it.effect.runIf(process.platform === 'linux')(
  'lists an untracked file whose name is not UTF-8, beside the others',
  () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const root = yield* files.makeTempDirectoryScoped();
      yield* createFixture(root);

      const name = Buffer.concat([Buffer.from(root + '/caf'), Buffer.from([0xe9])]);

      yield* Effect.promise(() => writeFile(name, 'Coffee\n'));

      const texts = yield* readAll(root);

      expect(texts.get('caf\uFFFD')).toContain('This file cannot be read.');
      expect(texts.get('notes draft.txt')).toContain('+Untracked');
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('reads an untracked file named -', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    yield* files.writeFileString(root + '/-', 'Dash\n');
    const review = yield* readReview(root).pipe(Effect.timeout('10 seconds'));
    const dash = review.files.find((file) => file.path === '-');

    if (!dash) {
      throw new Error('Missing the file named -');
    }

    expect(yield* review.readPage(dash.first)).toContain('+Dash');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('compares with the main branch when a tag is also named main', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    yield* run(root, ['tag', 'main', 'feature']);
    const review = yield* readReview(root);
    const readme = review.files.find((file) => file.path === 'README.md');

    if (!readme) {
      throw new Error('Missing README');
    }

    expect(review.base).toBe('main');
    expect(yield* review.readPage(readme.first)).toContain('+Committed');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('finds the hunk header by line, not after a Unicode line separator', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const content = Array.from({ length: 200 }, (_, index) => 'Row ' + index);
    content[150] = 'Before\u2028@@ after';
    yield* files.writeFileString(root + '/README.md', content.join('\n') + '\n');
    const review = yield* readReview(root);
    const file = review.files.find((item) => item.path === 'README.md');

    if (!file) {
      throw new Error('Missing README');
    }

    const page = yield* review.readPage(file.first + 1);
    expect(page).toMatch(/^@@ -\d+,\d+ \+\d+,\d+ @@\n/u);
    expect(page).toContain('+Before\u2028@@ after\n');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('keeps the rename source and a mode change beside content edits', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    yield* files.writeFileString(root + '/guide.md', 'More\n', { flag: 'a' });
    yield* files.chmod(root + '/README.md', 0o755);
    const review = yield* readReview(root);

    expect(review.files).toContainEqual(
      expect.objectContaining({ path: 'guide.md', status: 'R', from: 'manual.md' }),
    );

    expect(review.files).toContainEqual(
      expect.objectContaining({ path: 'README.md', mode: '100644 → 100755' }),
    );
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('keeps a/ and b/ prefixes when the repository turns them off', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    yield* run(root, ['config', 'diff.noprefix', 'true']);
    const review = yield* readReview(root);
    const pages = yield* Effect.forEach(review.files, (file) => review.readPage(file.first));
    const patches = pages.join('\n');

    expect(patches).toContain('diff --git a/README.md b/README.md');
    expect(patches).toContain('+++ b/notes draft.txt');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('reads Markdown context from the original base even after the branch moves', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const review = yield* readReview(root);
    const index = review.files.findIndex((file) => file.path === 'README.md');
    yield* run(root, ['branch', '-f', 'main', 'HEAD']);
    yield* files.writeFileString(root + '/README.md', 'later');
    expect(yield* review.readBase(index)).toBe('# Example\n');
    expect((yield* Effect.flip(review.readBase(-1))).message).toContain('Markdown');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect(
  'offers Markdown for regular files only and preserves a literal replacement character',
  () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const root = yield* files.makeTempDirectoryScoped();
      yield* createFixture(root);
      yield* files.symlink('README.md', root + '/link.md');
      yield* files.writeFileString(root + '/text.md', 'A \uFFFD character\n');
      const review = yield* readReview(root);
      const link = review.files.findIndex((file) => file.path === 'link.md');
      expect((yield* Effect.flip(review.readBase(link))).message).toContain('Markdown');
      const text = review.files.findIndex((file) => file.path === 'text.md');
      expect(yield* review.readBase(text)).toBe('');
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('validates original Markdown bytes before decoding and preserves a UTF-8 BOM', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const tail = '\n1\n2\n3\n4\n5\n';
    const good = '\uFEFF# Title' + tail;
    yield* files.writeFileString(root + '/bom.md', good);
    const invalid = Buffer.concat([Buffer.from([0xf0, 0x90, 0x80]), Buffer.from(tail)]);
    yield* files.writeFile(root + '/invalid.md', invalid);
    yield* run(root, ['add', 'bom.md', 'invalid.md']);

    yield* run(root, [
      '-c',
      'user.name=Lagotto',
      '-c',
      'user.email=test@example.invalid',
      'commit',
      '-m',
      'documents',
    ]);

    yield* run(root, ['branch', '-f', 'main', 'HEAD']);
    yield* files.writeFileString(root + '/bom.md', good + 'new\n');
    yield* files.writeFile(root + '/invalid.md', Buffer.concat([invalid, Buffer.from('new\n')]));
    const review = yield* readReview(root);
    const bom = review.files.findIndex((file) => file.path === 'bom.md');
    const bad = review.files.findIndex((file) => file.path === 'invalid.md');
    expect(yield* review.readBase(bom)).toBe(good);
    expect((yield* Effect.flip(review.readBase(bad))).message).toContain('Markdown');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('keeps empty context lines marked even when Git suppresses their prefix', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    yield* run(root, ['config', 'diff.suppressBlankEmpty', 'true']);
    yield* files.writeFileString(root + '/README.md', 'before\n\nold\n');
    yield* run(root, ['add', 'README.md']);

    yield* run(root, [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.invalid',
      'commit',
      '-m',
      'Blank context',
    ]);

    yield* run(root, ['branch', '-f', 'main', 'HEAD']);
    yield* files.writeFileString(root + '/README.md', 'before\n\nnew\n');
    const review = yield* readReview(root);
    const readme = review.files.find((file) => file.path === 'README.md');

    expect(yield* review.readPage(readme?.first ?? -1)).toContain(' before\n \n-old\n+new\n');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('excludes its own snapshot when temporary storage is in the checkout', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    yield* files.makeDirectory(root + '/scratch');
    yield* files.writeFileString(root + '/snapshot', 'user file');

    const load = readReview(root).pipe(
      Effect.updateService(FileSystem.FileSystem, (service) => ({
        ...service,
        makeTempDirectoryScoped: () =>
          service.makeTempDirectoryScoped({ directory: root + '/scratch' }),
      })),
    );

    const review = yield* load;
    const other = yield* load;
    expect(other.files).toEqual(review.files);
    const paths = review.files.map((file) => file.path);
    expect(paths.filter((path) => path.endsWith('snapshot'))).toEqual(['snapshot']);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('orders files for reading, counts their lines and says which are generated', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    yield* files.writeFileString(root + '/pnpm-lock.yaml', 'lockfileVersion: 1\n');
    yield* files.writeFileString(root + '/src/client.ts', 'export {};\n');
    yield* files.writeFileString(root + '/src/main.test.ts', 'test\n');
    yield* files.writeFileString(root + '/.gitattributes', 'client.ts linguist-generated\n');
    const review = yield* readReview(root);

    const listed = review.files.map((file) => [file.path, file.group, file.reason]);

    expect(listed).toEqual([
      ['src/main.ts', 'code', undefined],
      ['src/main.test.ts', 'tests', undefined],
      ['guide.md', 'docs', undefined],
      ['long.txt', 'docs', undefined],
      ['notes draft.txt', 'docs', undefined],
      ['README.md', 'docs', undefined],
      ['.gitattributes', 'config', undefined],
      ['src/client.ts', 'generated', 'marked as generated in .gitattributes'],
      ['pnpm-lock.yaml', 'generated', 'lock file'],
    ]);

    const counts = review.files.map((file) => [file.path, file.additions, file.deletions]);

    expect(counts).toContainEqual(['README.md', 2, 0]);
    expect(counts).toContainEqual(['long.txt', 2000, 0]);
    expect(counts).toContainEqual(['guide.md', 0, 0]);

    const readme = review.files.findIndex((file) => file.path === 'README.md');

    expect(yield* review.readBase(readme)).toBe('# Example\n');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('numbers pages in the order files are shown, so a selection can span files', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const review = yield* readReview(root);
    let next = 0;

    for (const file of review.files) {
      expect(file.first).toBe(next);
      next += file.pages.length;

      expect(yield* review.readPage(file.first)).toContain(file.path);
    }
  }).pipe(Effect.provide(NodeServices.layer)),
);

const gifAddress = (text: string) =>
  'data:image/gif;base64,' + Buffer.from(text).toString('base64');

it.effect('keeps both versions of a changed picture after the working file moves on', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const identity = ['-c', 'user.name=Lagotto', '-c', 'user.email=test@example.invalid'];

    const large = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(8_388_608)]);

    yield* files.writeFileString(root + '/changed.gif', 'GIF89a old');
    yield* files.writeFileString(root + '/gone.gif', 'GIF89a gone');
    yield* run(root, ['add', 'changed.gif', 'gone.gif']);
    yield* run(root, [...identity, 'commit', '-m', 'pictures']);
    yield* run(root, ['branch', '-f', 'main', 'HEAD']);
    yield* files.writeFileString(root + '/changed.gif', 'GIF89a \0new');
    yield* files.writeFileString(root + '/added.gif', 'GIF89a \0added');
    yield* files.writeFileString(root + '/fake.png', 'not a picture\0');
    yield* files.writeFile(root + '/large.gif', large);
    yield* files.symlink('added.gif', root + '/link.gif');
    yield* files.remove(root + '/gone.gif');

    const review = yield* readReview(root);
    const find = (path: string) => review.files.findIndex((file) => file.path === path);

    yield* files.writeFileString(root + '/changed.gif', 'GIF89a later');

    const changed = find('changed.gif');
    expect(yield* review.readPicture(changed, 'before')).toBe(gifAddress('GIF89a old'));
    expect(yield* review.readPicture(changed, 'after')).toBe(gifAddress('GIF89a \0new'));
    expect(yield* review.readPicture(find('added.gif'), 'before')).toBe('');

    expect(yield* review.readPicture(find('added.gif'), 'after')).toBe(
      gifAddress('GIF89a \0added'),
    );

    expect(yield* review.readPicture(find('gone.gif'), 'before')).toBe(gifAddress('GIF89a gone'));
    expect(yield* review.readPicture(find('gone.gif'), 'after')).toBe('');

    for (const path of ['fake.png', 'large.gif', 'link.gif', 'README.md']) {
      expect(find(path)).toBeGreaterThanOrEqual(0);
      const error = yield* Effect.flip(review.readPicture(find(path), 'after'));
      expect(error.message).toBe('Picture unavailable.');
    }
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('opens the review when a picture disappears before it is copied', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    yield* files.writeFileString(root + '/gone.gif', 'GIF89a \0');

    const review = yield* readReview(root).pipe(
      Effect.provideService(FileSystem.FileSystem, {
        ...files,
        copyFile: (from, to) => files.remove(from).pipe(Effect.andThen(files.copyFile(from, to))),
      }),
    );

    const gone = review.files.findIndex((file) => file.path === 'gone.gif');
    const error = yield* Effect.flip(review.readPicture(gone, 'after'));

    expect(error.message).toBe('Picture unavailable.');
    expect(yield* review.readPage(review.files[gone]?.first ?? -1)).toContain('gone.gif');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('streams multi-chunk UTF-8 patch pages without corrupting characters', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);

    // Keep the line long enough to split a UTF-8 character across two 64 KiB reads.
    const wide = 'åäöéü🚀'.repeat(8000);

    yield* files.writeFileString(root + '/wide.txt', wide + '\n');
    const review = yield* readReview(root);
    const file = review.files.find((entry) => entry.path === 'wide.txt');

    if (!file) {
      throw new Error('Missing wide.txt');
    }

    const page = yield* review.readPage(file.first);

    expect(page).toContain('+' + wide + '\n');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

const describeChanges = Effect.fn('describeChanges')(function* (root: string) {
  const { place, files, readChanges } = yield* readReview(root);
  const paths = files.map(({ path }) => path);

  // Ignore places because unrelated edits can move the same changes to other lines.
  const read = yield* Effect.forEach(paths, (_, index) =>
    readChanges(index).pipe(Effect.map(({ lines, rest }) => ({ lines, rest }))),
  );

  return { place, changes: new Map(paths.map((path, index) => [path, read[index]])) };
});

it.effect('sees the same changes after commits that leave them alone', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* run(root, ['init', '-q', '-b', 'main']);
    yield* run(root, ['config', 'user.name', 'Lagotto']);
    yield* run(root, ['config', 'user.email', 'fixture@example.invalid']);
    yield* run(root, ['config', 'commit.gpgSign', 'false']);
    const lines = Array.from({ length: 60 }, (_, index) => 'line ' + index);

    const code = (all: readonly string[]) =>
      files.writeFileString(root + '/code.ts', all.join('\n') + '\n');

    yield* code(lines);
    yield* files.writeFileString(root + '/picture.bin', 'a\0b');
    yield* run(root, ['add', '.']);
    yield* run(root, ['commit', '-qm', 'Base']);
    yield* run(root, ['switch', '-qc', 'feature']);

    const edited = lines.with(40, 'edited');
    yield* code(edited);
    yield* files.writeFileString(root + '/picture.bin', 'a\0c');
    yield* files.writeFileString(root + '/new.ts', 'new\n');

    for (const name of ['link', 'a link', 'länk', 'a "link"\t\\']) {
      yield* files.symlink('code.ts', root + '/' + name);
    }

    const before = yield* describeChanges(root);

    yield* run(root, ['add', '.']);
    yield* run(root, ['commit', '-qm', 'Change']);
    yield* run(root, ['switch', '-q', 'main']);
    yield* code(['above', ...lines]);
    yield* run(root, ['commit', '-qam', 'Move the lines']);
    yield* run(root, ['switch', '-q', 'feature']);
    yield* run(root, ['merge', '-q', '-m', 'Merge', 'main']);

    expect(yield* describeChanges(root)).toEqual(before);

    yield* code(['above', ...edited.with(40, 'edited again')]);
    yield* files.writeFileString(root + '/picture.bin', 'a\0d');
    const { changes } = yield* describeChanges(root);

    expect(changes.get('code.ts')).not.toEqual(before.changes.get('code.ts'));
    expect(changes.get('picture.bin')).not.toEqual(before.changes.get('picture.bin'));
    expect(changes.get('new.ts')).toEqual(before.changes.get('new.ts'));
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('tells two targets of a new link apart by bytes that are not text', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const read: unknown[] = [];

    for (const byte of [0xe9, 0xe8]) {
      const target = Buffer.concat([Buffer.from('caf'), Buffer.from([byte])]);
      yield* Effect.promise(() => symlink(target, root + '/link'));
      read.push((yield* describeChanges(root)).changes.get('link'));
      yield* run(root, ['add', 'link']);
      expect((yield* describeChanges(root)).changes.get('link')).toEqual(read.at(-1));
      yield* run(root, ['rm', '-qf', 'link']);
    }

    expect(read[0]).not.toEqual(read[1]);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('tells two branches apart by bytes that are not text', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const commit = yield* run(root, ['rev-parse', 'HEAD']);
    const branches: string[] = [];

    for (const bytes of [[0xe9], [0xe8], [0xc3, 0xa9]]) {
      const name = Buffer.concat([Buffer.from('refs/heads/caf'), Buffer.from(bytes)]);
      const ref = Buffer.concat([Buffer.from(commit + ' '), name, Buffer.from('\n')]);
      const head = Buffer.concat([Buffer.from('ref: '), name, Buffer.from('\n')]);

      // Some file systems refuse such a name, but Git also reads it from this file.
      yield* files.writeFile(root + '/.git/packed-refs', ref);
      yield* files.writeFile(root + '/.git/HEAD', head);
      branches.push((yield* readReview(root)).place.branch);
    }

    expect(new Set(branches).size).toBe(branches.length);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect(
  'names the same place from a worktree and a subfolder, and its own without a branch',
  () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const root = yield* files.makeTempDirectoryScoped();
      const other = (yield* files.makeTempDirectoryScoped()) + '/other';
      yield* createFixture(root);
      yield* run(root, ['worktree', 'add', '-q', other, '-b', 'topic', 'feature']);
      yield* run(root, ['switch', '-q', '--detach']);

      const { place: detached } = yield* readReview(root);
      const { place: topic } = yield* readReview(other);
      yield* run(other, ['switch', '-q', 'feature']);
      const { place: feature } = yield* readReview(other + '/src');
      yield* run(other, ['switch', '-q', '--detach']);
      yield* run(root, ['switch', '-q', 'feature']);

      expect((yield* readReview(root)).place).toEqual(feature);
      expect(topic).toEqual({ ...feature, branch: 'refs/heads/topic' });
      expect(detached.branch).toBe('');
      expect((yield* readReview(other)).place).not.toEqual(detached);
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('reads the hidden lines of a renamed file as they were when the review opened', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    yield* run(root, ['switch', '-qf', 'main']);
    const lines = Array.from({ length: 300 }, (_, index) => '  🦊\t' + (index + 1) + '\r');

    lines[9] = 'export const start = () => {';
    yield* files.writeFileString(root + '/old name.ts', lines.join('\n'));
    yield* run(root, ['add', '.']);

    yield* run(root, [
      '-c',
      'user.name=Lagotto',
      '-c',
      'user.email=fixture@example.invalid',
      'commit',
      '-qm',
      'Long file',
      '--no-gpg-sign',
    ]);

    yield* run(root, ['switch', '-q', '-c', 'long']);
    yield* run(root, ['mv', 'old name.ts', 'new.ts']);
    const changed = ['first', ...lines.with(99, 'changed'), 'last'];

    changed.splice(201, 1);
    yield* files.writeFileString(root + '/new.ts', changed.join('\n'));

    const review = yield* readReview(root);
    const index = review.files.findIndex((file) => file.path === 'new.ts');

    yield* files.writeFileString(root + '/new.ts', 'edited later');

    expect(review.files[index]?.gaps).toEqual([
      [1, 1, 0],
      [4, 5, 93],
      [104, 105, 94],
      [205, 205, 92],
      [301, 302],
    ]);

    const headings = [1, 2, 3].map((gap) => ({ gap, line: 10, text: 'export const start = ()' }));

    // The old last line gains only a newline, so ignoring whitespace gives us quietHeadings.
    expect(yield* review.readOldFile(index)).toEqual({
      lines: 300,
      headings,
      quietHeadings: headings,
    });

    const page = yield* review.readHidden({ index, old: 104, next: 105, lines: 94 });
    const shown = page.split('\n');

    expect(shown[0]).toBe('@@ -104,94 +105,94 @@');
    const expected = lines.slice(103, 197).map((line) => ' ' + line);

    expect(shown.slice(1, -1)).toEqual(expected);

    const query = lines[120] ?? '';

    const search = (opened: readonly [number, number][]) =>
      review.searchText(query, {
        files: [index],
        hidden: [],
        opened: [{ index, lines: opened }],
        quiet: [],
      });

    const found = yield* search([[111, 131]]);

    expect(found.lines.map(({ kind, line }) => [kind, line])).toContainEqual(['unchanged', 122]);
    expect((yield* search([[126, 131]])).lines.map(({ line }) => line)).not.toContain(122);

    const past = yield* Effect.flip(review.readHidden({ index, old: 300, next: 301, lines: 2 }));

    expect(past.message).toContain('no such lines');
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('has no hidden lines to read in a file that was added', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    const review = yield* readReview(root);
    const index = review.files.findIndex((file) => file.path === 'long.txt');

    expect(review.files[index]).not.toHaveProperty('gaps');
    expect((yield* Effect.flip(review.readOldFile(index))).message).toContain('no hidden lines');
    expect((yield* Effect.flip(review.readOldFile(-1))).message).toContain('no hidden lines');
  }).pipe(Effect.provide(NodeServices.layer)),
);

const commitBase = Effect.fn('commitBase')(function* (
  root: string,
  contents: Readonly<Record<string, string>>,
) {
  const files = yield* FileSystem.FileSystem;

  yield* run(root, ['init', '-q', '-b', 'main']);
  yield* run(root, ['config', 'user.name', 'Lagotto']);
  yield* run(root, ['config', 'user.email', 'fixture@example.invalid']);
  yield* run(root, ['config', 'commit.gpgSign', 'false']);

  for (const [name, text] of Object.entries(contents)) {
    yield* files.writeFileString(root + '/' + name, text);
  }

  yield* run(root, ['add', '.']);
  yield* run(root, ['commit', '-qm', 'Base']);
  yield* run(root, ['switch', '-qc', 'feature']);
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

    yield* run(root, ['mv', 'old.ts', 'é "new".ts']);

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

    yield* run(root, [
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

    yield* run(root, ['config', 'filter.edit.clean', `if ${isSecond}; then exit 1; else cat; fi`]);
    yield* run(root, ['config', 'filter.edit.required', 'true']);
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
    yield* run(root, ['add', '.']);
    yield* run(root, ['commit', '-qm', 'Link']);
    yield* run(root, ['branch', '-f', 'main']);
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
