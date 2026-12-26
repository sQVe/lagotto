import { chmod, readdir, readFile, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import { relative } from 'node:path';

import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import type { Scope } from 'effect';
import { ChildProcess, ChildProcessSpawner } from 'effect/process';
import { expect } from 'vitest';

import { readReview } from '../src/core/git/git.ts';
import { runGit } from './runGit.ts';

process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

const long = (first: string) =>
  [first, ...Array.from({ length: 30 }, (_, n) => 'Line ' + n), ''].join('\n');

const windows = (text: string) => text.replaceAll('\n', '\r\n');

/** A branch with an edited, a renamed, a linked and an untracked file, and a submodule. */
const prepare = Effect.fn('prepare')(function* () {
  const files = yield* FileSystem.FileSystem;
  const folder = yield* files.makeTempDirectoryScoped();
  const root = folder + '/repository';
  const other = folder + '/other';
  const git = (...args: string[]) => runGit(root, args);

  const write = (path: string, text: string) =>
    Effect.promise(() => writeFile(root + '/' + path, text));

  for (const path of [root, other]) {
    yield* files.makeDirectory(path);
    yield* runGit(path, ['init', '-q', '-b', 'main']);
    yield* files.writeFileString(path + '/kept.txt', long('Kept'));
    yield* files.writeFileString(path + '/edited.txt', long('Base'));
    yield* files.writeFileString(path + '/old.txt', long('Moved'));
    yield* files.writeFileString(path + '/.gitignore', 'ignored.txt\n');
    yield* runGit(path, ['add', '.']);
    yield* runGit(path, ['commit', '-qm', 'Base']);
  }

  yield* git('-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', other, 'module');
  yield* Effect.promise(() => symlink('kept.txt', root + '/link'));
  yield* git('add', '.');
  yield* git('commit', '-qm', 'More');
  yield* git('checkout', '-qb', 'feature');
  yield* write('edited.txt', long('Edited'));
  yield* git('mv', 'old.txt', 'new.txt');
  yield* git('commit', '-qam', 'Work');
  yield* write('untracked.txt', 'Untracked\n');

  const review = yield* readReview(root);

  /** Names what changed, with a minus for a file that no longer differs. */
  const look = Effect.gen(function* () {
    const found = yield* review.findChanges;

    return (
      found && {
        ...(found.branch === undefined ? {} : { branch: found.branch }),
        files: found.files.map(
          ({ index, differs }) => (differs ? '' : '-') + review.files[index]?.path,
        ),
        added: found.added,
      }
    );
  });

  return { files, root, git, write, look };
});

type Repository = Effect.Success<ReturnType<typeof prepare>>;

const nothing = { files: [], added: 0 };

const cases = [
  [
    'an edited file',
    { files: ['edited.txt'], added: 0 },
    ({ write }: Repository) => write('edited.txt', long('Newer')),
  ],
  [
    'a renamed file that is edited',
    { files: ['new.txt'], added: 0 },
    ({ write }) => write('new.txt', long('Newer')),
  ],
  [
    'an edited untracked file',
    { files: ['untracked.txt'], added: 0 },
    ({ write }) => write('untracked.txt', 'Newer\n'),
  ],
  ['a new file', { files: [], added: 1 }, ({ write }) => write('added.txt', 'New\n')],
  [
    'a new file with an odd name',
    { files: [], added: 1 },
    ({ write }) => write('"å\n\t.txt', 'New\n'),
  ],
  [
    'the first edit of another file',
    { files: [], added: 1 },
    ({ write }) => write('kept.txt', long('Newer')),
  ],
  [
    'a file that is deleted',
    { files: ['-untracked.txt'], added: 0 },
    ({ root }) => Effect.promise(() => rm(root + '/untracked.txt')),
  ],
  [
    'a file that is as in the base again',
    { files: ['-edited.txt'], added: 0 },
    ({ write }) => write('edited.txt', long('Base')),
  ],
  [
    'a file that can run now',
    { files: ['edited.txt'], added: 0 },
    ({ root }) => Effect.promise(() => chmod(root + '/edited.txt', 0o755)),
  ],
  [
    'a link to another file',
    { files: [], added: 1 },
    ({ root }) =>
      Effect.promise(async () => {
        await rm(root + '/link');
        await symlink('edited.txt', root + '/link');
      }),
  ],
  [
    'another commit in a submodule',
    { files: [], added: 1 },
    ({ root }) => runGit(root + '/module', ['commit', '-q', '--allow-empty', '-m', 'Next']),
  ],
  [
    'another branch with the same files',
    { branch: 'fix/rounding', ...nothing },
    ({ git }) => git('checkout', '-qb', 'fix/rounding'),
  ],
  [
    'no branch',
    { branch: expect.stringMatching(/^[0-9a-f]{7,}$/u) as unknown, ...nothing },
    ({ git }) => git('checkout', '-q', '--detach'),
  ],
  [
    'a file that is only touched',
    nothing,
    ({ root }) => Effect.promise(() => utimes(root + '/edited.txt', 1, 1)),
  ],
  [
    'a file that is put back',
    nothing,
    ({ write, look }) =>
      write('edited.txt', long('Newer')).pipe(
        Effect.andThen(look),
        Effect.andThen(write('edited.txt', long('Edited'))),
      ),
  ],
  ['the same files staged', nothing, ({ git }) => git('add', '.')],
  [
    'the same files committed',
    nothing,
    ({ git }) => git('add', '.').pipe(Effect.andThen(git('commit', '-qm', 'Rest'))),
  ],
  ['an ignored file', nothing, ({ write }) => write('ignored.txt', 'Ignored\n')],
  ['a file edited inside a submodule', nothing, ({ write }) => write('module/kept.txt', 'Newer\n')],
  [
    'a new repository that is only a folder here',
    { files: [], added: 1 },
    ({ root, files }) =>
      Effect.gen(function* () {
        const nested = root + '/nested';

        yield* files.makeDirectory(nested);
        yield* runGit(nested, ['init', '-q']);
        yield* runGit(nested, ['commit', '-q', '--allow-empty', '-m', 'Nested']);
      }),
  ],
  [
    'another branch without a common base',
    { branch: 'pages', files: expect.anything() as unknown, added: expect.any(Number) as unknown },
    ({ git }) => git('checkout', '-q', '--orphan', 'pages'),
  ],
  [
    'a base that moved on',
    nothing,
    ({ git }) =>
      Effect.gen(function* () {
        const next = yield* git('commit-tree', 'main^{tree}', '-p', 'main', '-m', 'Next');
        yield* git('update-ref', 'refs/heads/main', next);
      }),
  ],
  [
    'a rebase that leaves the same diff',
    nothing,
    ({ git }) =>
      Effect.gen(function* () {
        const next = yield* git('commit-tree', 'main^{tree}', '-p', 'main', '-m', 'Next');
        yield* git('update-ref', 'refs/heads/main', next);
        yield* git('rebase', '-q', 'main');
      }),
  ],
] as const satisfies readonly (readonly [
  string,
  unknown,
  (
    repository: Repository,
  ) => Effect.Effect<unknown, unknown, NodeServices.NodeServices | Scope.Scope>,
])[];

for (const [name, expected, change] of cases) {
  it.live('looks for ' + name, () =>
    Effect.gen(function* () {
      const repository = yield* prepare();

      expect(yield* repository.look).toEqual(nothing);
      yield* change(repository);
      expect(yield* repository.look).toEqual(expected);
      // The second look answers from what the first one read.
      expect(yield* repository.look).toEqual(expected);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
}

it.live('gives a file another version only when its diff changes', () =>
  Effect.gen(function* () {
    const { git, root, write } = yield* prepare();

    const versions = Effect.map(readReview(root), ({ files }) =>
      Object.fromEntries(files.map(({ path, version }) => [path, version])),
    );

    const before = yield* versions;

    yield* git('add', '.');
    yield* git('commit', '-qm', 'Rest');
    expect(yield* versions).toEqual(before);

    yield* write('edited.txt', long('Newer'));
    const { 'edited.txt': edited, ...others } = yield* versions;

    expect(edited).not.toBe(before['edited.txt']);
    expect({ ...others, 'edited.txt': before['edited.txt'] }).toEqual(before);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('leaves the index alone, however Git refreshes it', () =>
  Effect.gen(function* () {
    const { git, root, look } = yield* prepare();
    const inode = Effect.promise(async () => (await stat(root + '/.git/index')).ino);

    yield* git('config', 'diff.autoRefreshIndex', 'false');
    const before = yield* inode;

    yield* Effect.promise(() => utimes(root + '/kept.txt', 1, 1));
    expect(yield* look).toEqual(nothing);
    expect(yield* inode).toBe(before);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

const indexes = [
  ['the index', ({ root }: Repository) => Effect.succeed(root)],
  [
    'a split index',
    ({ root, git }: Repository) =>
      // Git then writes a new shared part each time.
      git('config', 'splitIndex.maxPercentChange', '0').pipe(
        Effect.andThen(git('update-index', '--split-index')),
        Effect.as(root),
      ),
  ],
  [
    'the index of a linked worktree',
    ({ root, git }: Repository) =>
      git('worktree', 'add', '-q', '-b', 'linked', root + '-linked').pipe(
        Effect.as(root + '-linked'),
      ),
  ],
] as const;

/** What changes when Git writes the index. A lock only changes the time of the folder. */
const inspectIndex = (gitFolder: string) =>
  Effect.promise(async () => {
    const { ino, mtimeNs } = await stat(gitFolder + '/index', { bigint: true });
    const folder = await stat(gitFolder, { bigint: true });
    const bytes = await readFile(gitFolder + '/index', 'base64');

    return { ino, mtimeNs, bytes, names: await readdir(gitFolder), locked: folder.mtimeNs };
  });

const statusesIn = ({ files }: Effect.Success<ReturnType<typeof readReview>>) =>
  files.map(({ path, status }) => path + ' ' + status).toSorted();

for (const [name, choose] of indexes) {
  it.live('loads a review from ' + name + ' without writing or locking it', () =>
    Effect.gen(function* () {
      const root = yield* choose(yield* prepare());
      const gitFolder = yield* runGit(root, ['rev-parse', '--absolute-git-dir']);

      yield* Effect.promise(() => writeFile(root + '/staged.txt', 'Staged\n'));
      yield* runGit(root, ['add', 'staged.txt']);
      yield* Effect.promise(() => utimes(root + '/kept.txt', 1, 1));

      const before = yield* inspectIndex(gitFolder);
      const statuses = statusesIn(yield* readReview(root));

      expect(yield* inspectIndex(gitFolder)).toEqual(before);
      expect(statuses).toContain('staged.txt A');
      expect(statuses.join('\n')).not.toContain('kept.txt');
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.live('lists the branches from ' + name + ' without writing or locking it', () =>
    Effect.gen(function* () {
      const root = yield* choose(yield* prepare());
      const gitFolder = yield* runGit(root, ['rev-parse', '--absolute-git-dir']);
      const { files, findBases } = yield* readReview(root);

      yield* Effect.promise(() => utimes(root + '/kept.txt', 1, 1));

      const before = yield* inspectIndex(gitFolder);
      const bases = yield* findBases;

      expect(yield* inspectIndex(gitFolder)).toEqual(before);
      expect(bases.default.files).toBe(files.length);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
}

it.live('loads a review while another Git command holds the lock of the index', () =>
  Effect.gen(function* () {
    const { files, root } = yield* prepare();
    const lock = root + '/.git/index.lock';

    yield* files.writeFileString(lock, 'Half done');
    yield* Effect.promise(() => utimes(root + '/kept.txt', 1, 1));

    const statuses = statusesIn(yield* readReview(root));

    expect(statuses).toEqual(['edited.txt M', 'new.txt R', 'untracked.txt ?']);
    expect(yield* files.readFileString(lock)).toBe('Half done');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('takes a missing index for an empty one, as Git does', () =>
  Effect.gen(function* () {
    const { files, root } = yield* prepare();

    yield* files.remove(root + '/.git/index');

    const statuses = statusesIn(yield* readReview(root));

    expect(statuses).toEqual(expect.arrayContaining(['kept.txt ?', 'kept.txt D']));
    expect(yield* files.exists(root + '/.git/index')).toBe(false);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('loads a review when the path of the temporary folder is relative', () =>
  Effect.gen(function* () {
    const { files, root } = yield* prepare();
    const folder = yield* files.makeTempDirectoryScoped();
    // Only this project has the folder it starts with, so from the repository it leads nowhere.
    const path = 'src/' + relative('src', folder);

    const review = yield* readReview(root).pipe(
      Effect.updateService(FileSystem.FileSystem, (service) => ({
        ...service,
        makeTempDirectoryScoped: () => Effect.succeed(path),
      })),
    );

    expect(statusesIn(review)).toEqual(['edited.txt M', 'new.txt R', 'untracked.txt ?']);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('lists a file once when the index changes while Git reads', () =>
  Effect.gen(function* () {
    const { git, root } = yield* prepare();
    let isDiffRead = false;

    const changeIndex = git('add', 'untracked.txt').pipe(
      Effect.andThen(git('rm', '-q', '--cached', 'edited.txt')),
    );

    const review = yield* readReview(root).pipe(
      Effect.updateService(ChildProcessSpawner.ChildProcessSpawner, (service) => ({
        ...service,
        spawn: (command) => {
          const words = ChildProcess.isStandardCommand(command) ? command.args : [];
          const isListing = isDiffRead && words.includes('--others');

          isDiffRead ||= words.includes('--find-renames');

          const meanwhile = isListing ? changeIndex : Effect.void;

          return meanwhile.pipe(
            Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, service),
            Effect.andThen(service.spawn(command)),
          );
        },
      })),
    );

    expect(yield* git('status', '--short')).toContain('A  untracked.txt');
    expect(statusesIn(review)).toEqual(['edited.txt M', 'new.txt R', 'untracked.txt ?']);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('lists the branches from a copy that a check for changes leaves alone', () =>
  Effect.gen(function* () {
    const { git, root } = yield* prepare();
    const { files, findBases, findChanges } = yield* readReview(root);

    // The check copies the index because of the touched file, and that copy lacks the link.
    const check = git('rm', '-q', '--cached', 'link').pipe(
      Effect.andThen(Effect.promise(() => utimes(root + '/kept.txt', 1, 1))),
      Effect.andThen(findChanges),
      Effect.asVoid,
      Effect.orDie,
    );

    const bases = yield* findBases.pipe(
      Effect.updateService(ChildProcessSpawner.ChildProcessSpawner, (service) => ({
        ...service,
        spawn: (command) => {
          const words = ChildProcess.isStandardCommand(command) ? command.args : [];
          const meanwhile = words.includes('--others') ? check : Effect.void;

          return meanwhile.pipe(
            Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, service),
            Effect.andThen(service.spawn(command)),
          );
        },
      })),
    );

    expect(yield* git('status', '--short')).toContain('D  link');
    expect(bases.default.files).toBe(files.length);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('finds an edit in the same second as the index, of the same size', () =>
  Effect.gen(function* () {
    const { git, root, write, look } = yield* prepare();
    const second = 1_700_000_000;
    const age = (path: string) => Effect.promise(() => utimes(root + path, second, second));

    yield* git('config', 'core.trustctime', 'false');
    yield* age('/kept.txt');
    yield* git('add', 'kept.txt');
    yield* age('/.git/index');
    yield* write('kept.txt', long('Edit'));
    yield* age('/kept.txt');

    expect(yield* look).toEqual({ files: [], added: 1 });
    expect((yield* readReview(root)).files.map(({ path }) => path)).toContain('kept.txt');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('knows a submodule by its commit', () =>
  Effect.gen(function* () {
    const { git, root } = yield* prepare();
    const commit = ['commit', '-q', '--allow-empty', '-m', 'Next'];
    const read = readReview(root);

    const versionOf = ({ files }: Effect.Success<typeof read>) =>
      files.find(({ path }) => path === 'module')?.version;

    yield* runGit(root + '/module', commit);
    const before = yield* read;

    yield* git('add', 'module');
    expect(yield* before.findChanges).toEqual(nothing);

    yield* git('commit', '-qm', 'Module');
    yield* git('submodule', '--quiet', 'deinit', '--force', 'module');
    yield* git('commit', '-q', '--allow-empty', '-m', 'Next');
    expect(yield* before.findChanges).toEqual(nothing);

    const version = versionOf(before);

    expect(version).toBeDefined();
    expect(versionOf(yield* read)).toBe(version);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('counts line endings as the diff does', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    const git = (...args: string[]) => runGit(root, args);
    const write = (path: string, text: string) => files.writeFileString(root + '/' + path, text);

    yield* git('init', '-q', '-b', 'main');
    yield* write('edited.txt', windows(long('Base')));
    yield* write('kept.txt', windows(long('Kept')));
    yield* git('add', '.');
    yield* git('commit', '-qm', 'Base');
    yield* git('config', 'core.autocrlf', 'true');
    yield* write('edited.txt', windows(long('Edited')));

    const { findChanges } = yield* readReview(root);
    const edited = { files: [{ index: 0, differs: true }], added: 0 };

    yield* Effect.promise(() => utimes(root + '/kept.txt', 1, 1));
    expect(yield* findChanges).toEqual(nothing);
    yield* git('add', 'kept.txt');
    expect(yield* findChanges).toEqual(nothing);
    yield* write('edited.txt', long('Edited'));
    expect(yield* findChanges).toEqual(edited);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('says nothing during a rebase', () =>
  Effect.gen(function* () {
    const { git, look, write, files, root } = yield* prepare();

    yield* files.makeDirectory(root + '/.git/rebase-merge');
    yield* write('edited.txt', long('Half done'));
    expect(yield* look).toBeUndefined();

    yield* files.remove(root + '/.git/rebase-merge', { recursive: true });
    expect(yield* look).toEqual({ files: ['edited.txt'], added: 0 });
    expect(yield* git('status', '--short')).toContain('edited.txt');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
