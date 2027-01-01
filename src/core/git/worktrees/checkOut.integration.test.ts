import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, Fiber, FileSystem, Option, Schedule } from 'effect';
import { expect } from 'vitest';

import { runGit } from '../../../../tests/runGit.ts';
import { checkOut } from './checkOut.ts';

process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

const branch = 'feat/queue';

/** Another computer that pushes a branch, and a clone here that has not heard of it. */
const start = Effect.fn('start')(function* (kind: 'plain' | 'bare') {
  const files = yield* FileSystem.FileSystem;
  const top = yield* files.realPath(yield* files.makeTempDirectoryScoped());
  const [origin, there, work] = [top + '/origin.git', top + '/there', top + '/work'];
  const main = kind === 'bare' ? work + '/.bare' : work + '/shop';
  const repository = kind === 'bare' ? main : main + '/.git';

  const push = Effect.fnUntraced(function* (text: string) {
    yield* files.writeFileString(there + '/queue.ts', text);
    yield* runGit(there, ['add', '.']);
    yield* runGit(there, ['commit', '-qm', text]);
    yield* runGit(there, ['push', '-q', 'origin', 'HEAD']);

    return yield* runGit(there, ['rev-parse', 'HEAD']);
  });

  yield* runGit(top, ['init', '-q', '--bare', '-b', 'main', origin]);
  yield* runGit(top, ['init', '-q', '-b', 'main', there]);
  yield* runGit(there, ['remote', 'add', 'origin', origin]);
  yield* push('one');
  yield* files.makeDirectory(work);

  const bare = kind === 'bare' ? ['--bare'] : [];

  yield* runGit(top, ['clone', '-q', '--single-branch', ...bare, origin, main]);

  // T3 names a remote by its address, which Git can lead elsewhere.
  yield* runGit(main, ['remote', 'set-url', 'origin', 'git@example.com:acme/shop.git']);
  yield* runGit(main, ['config', 'url.' + origin + '.insteadOf', 'git@example.com:acme/shop.git']);
  yield* runGit(there, ['switch', '-qc', branch]);

  const get = (asked = branch) =>
    checkOut({ repository, branch: asked, remote: 'example.com/acme/shop' });

  /** All that a refusal must leave as it is. */
  const look = Effect.all([
    runGit(main, ['for-each-ref']),
    runGit(main, ['worktree', 'list']),
    files.readDirectory(work),
  ]);

  return { files, get, look, main, origin, push, work };
});

it.live.each(['plain', 'bare'] as const)(
  'gets the newest pushed commit in a worktree beside a %s repository',
  (kind) =>
    Effect.gen(function* () {
      const { get, push, work, main } = yield* start(kind);

      yield* push('two');
      const newest = yield* push('three');
      const folder = yield* get();

      expect(folder).toBe(work + '/feat-queue');
      expect(yield* runGit(folder, ['rev-parse', 'HEAD'])).toBe(newest);
      expect(yield* runGit(folder, ['branch', '--show-current'])).toBe(branch);
      expect(yield* runGit(folder, ['status', '--porcelain'])).toBe('');
      // So that a later pull or push goes to the same branch.
      expect(yield* runGit(main, ['config', 'branch.' + branch + '.remote'])).toBe('origin');

      expect(yield* runGit(main, ['config', 'branch.' + branch + '.merge'])).toBe(
        'refs/heads/' + branch,
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('uses the branch that is here when it is the same', () =>
  Effect.gen(function* () {
    const { get, push, main } = yield* start('plain');
    const newest = yield* push('two');

    yield* runGit(main, ['fetch', '-q', 'origin', branch + ':' + branch]);

    const folder = yield* get();

    expect(yield* runGit(folder, ['rev-parse', branch])).toBe(newest);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('says why it cannot, and changes nothing', () =>
  Effect.gen(function* () {
    const { files, get, look, main, origin, push, work } = yield* start('plain');

    const refuse = Effect.fnUntraced(function* (why: string) {
      const before = yield* look;
      const { message } = yield* Effect.flip(get());

      expect(message).toContain(why);
      expect(yield* look).toEqual(before);
    });

    yield* refuse('is not pushed yet');
    yield* push('two');
    yield* files.makeDirectory(work + '/feat-queue');
    yield* refuse('There is already a folder');
    yield* files.remove(work + '/feat-queue');
    yield* runGit(main, ['branch', branch]);
    yield* refuse('with other commits');
    yield* runGit(main, ['branch', '-D', branch]);
    yield* files.rename(origin, origin + '.away');
    yield* refuse('cannot reach the remote origin');
    yield* runGit(main, ['remote', 'remove', 'origin']);
    yield* refuse('no remote');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('does not take a longer name for the branch', () =>
  Effect.gen(function* () {
    const { get, push } = yield* start('plain');

    yield* push('two');
    expect((yield* Effect.flip(get('queue'))).message).toContain('is not pushed yet');
    expect((yield* Effect.flip(get('feat/*'))).message).toContain('is not pushed yet');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('leaves other branches alone when the remote also leads there', () =>
  Effect.gen(function* () {
    const { get, main, push } = yield* start('bare');

    yield* push('two');

    yield* runGit(main, [
      'config',
      'remote.origin.fetch',
      '+refs/heads/' + branch + ':refs/heads/own',
    ]);

    yield* runGit(main, ['config', 'fetch.prune', 'true']);
    yield* runGit(main, ['branch', 'own', 'main']);

    const before = yield* runGit(main, ['rev-parse', 'main', 'own']);

    yield* get();
    expect(yield* runGit(main, ['rev-parse', 'main', 'own'])).toBe(before);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('puts nothing beside a Git folder that is elsewhere', () =>
  Effect.gen(function* () {
    const { files, main, push } = yield* start('plain');
    const elsewhere = yield* files.realPath(yield* files.makeTempDirectoryScoped());
    const repository = elsewhere + '/inner/git';

    yield* push('two');
    yield* files.makeDirectory(elsewhere + '/inner');
    yield* runGit(main, ['init', '-q', '--separate-git-dir', repository]);

    const asked = checkOut({ repository, branch, remote: 'example.com/acme/shop' });

    expect((yield* Effect.flip(asked)).message).toContain('cannot find the main folder');
    expect(yield* files.readDirectory(elsewhere)).toEqual(['inner']);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('leaves a branch alone that the name of the pushed one leads to', () =>
  Effect.gen(function* () {
    const { get, main, push } = yield* start('plain');
    const newest = yield* push('two');
    const before = yield* runGit(main, ['rev-parse', 'main']);

    yield* runGit(main, ['symbolic-ref', 'refs/remotes/origin/' + branch, 'refs/heads/main']);

    const folder = yield* get();

    expect(yield* runGit(folder, ['rev-parse', 'HEAD'])).toBe(newest);
    expect(yield* runGit(main, ['rev-parse', 'main'])).toBe(before);
    expect(yield* runGit(main, ['status', '--porcelain'])).toBe('');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('gets a branch while an older one that is gone has the start of its name', () =>
  Effect.gen(function* () {
    const { get, main, push } = yield* start('plain');
    const newest = yield* push('two');

    yield* runGit(main, ['update-ref', 'refs/remotes/origin/feat', 'main']);

    expect(yield* runGit(yield* get(), ['rev-parse', 'HEAD'])).toBe(newest);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('fetches from the first address of a remote, as Git does', () =>
  Effect.gen(function* () {
    const { get, look, main, push } = yield* start('plain');

    yield* push('two');
    yield* runGit(main, ['remote', 'set-url', 'origin', 'git@example.com:acme/fork.git']);
    yield* runGit(main, ['config', '--add', 'remote.origin.url', 'git@example.com:acme/shop.git']);

    const before = yield* look;

    expect((yield* Effect.flip(get())).message).toContain('no remote');
    expect(yield* look).toEqual(before);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('leaves no branch behind when Git cannot write the files', () =>
  Effect.gen(function* () {
    const { files, get, main, push, work } = yield* start('plain');

    yield* runGit(main, ['config', 'filter.broken.smudge', 'false']);
    yield* runGit(main, ['config', 'filter.broken.required', 'true']);
    yield* files.writeFileString(main + '/.git/info/attributes', '*.ts filter=broken');
    yield* push('two');

    expect((yield* Effect.flip(get())).message).toContain('could not make a worktree');
    expect(yield* runGit(main, ['branch', '--list', branch])).toBe('');
    expect(yield* files.readDirectory(work)).toEqual(['shop']);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('gives one of two branches the folder that both would get', () =>
  Effect.gen(function* () {
    const { get, main, push } = yield* start('plain');
    yield* push('two');
    yield* runGit(main, ['push', '-q', 'origin', 'main:refs/heads/feat-queue']);

    const results = yield* Effect.all([Effect.option(get()), Effect.option(get('feat-queue'))], {
      concurrency: 'unbounded',
    });

    const made = results.filter(Option.isSome);
    const branches = yield* runGit(main, ['branch', '--format=%(refname:short)']);

    expect(made).toHaveLength(1);
    expect(branches.split('\n')).toHaveLength(2);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('leaves no branch behind when the reader stops it', () =>
  Effect.gen(function* () {
    const { files, get, main, push } = yield* start('plain');

    yield* runGit(main, ['config', 'filter.slow.smudge', `touch ${main}/.git/began; sleep 5; cat`]);
    yield* files.writeFileString(main + '/.git/info/attributes', '*.ts filter=slow');
    yield* push('two');

    const getting = yield* Effect.forkChild(get());

    yield* files
      .exists(main + '/.git/began')
      .pipe(Effect.repeat({ until: (began) => began, schedule: Schedule.spaced('50 millis') }));

    yield* Fiber.interrupt(getting);
    expect(yield* runGit(main, ['branch', '--list', branch])).toBe('');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps a branch that got a commit while Git could not write the files', () =>
  Effect.gen(function* () {
    const { files, get, main, push } = yield* start('plain');
    const own = yield* runGit(main, ['commit-tree', '-m', 'own', 'main^{tree}']);
    const move = `git --git-dir=${main}/.git update-ref refs/heads/${branch} ${own}; false`;

    yield* runGit(main, ['config', 'filter.moves.smudge', move]);
    yield* runGit(main, ['config', 'filter.moves.required', 'true']);
    yield* files.writeFileString(main + '/.git/info/attributes', '*.ts filter=moves');
    yield* push('two');
    yield* Effect.flip(get());

    expect(yield* runGit(main, ['rev-parse', branch])).toBe(own);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('leaves a worktree alone that is on the branch without commits', () =>
  Effect.gen(function* () {
    const { get, main, push } = yield* start('plain');

    yield* push('two');
    yield* runGit(main, ['switch', '-q', '--orphan', branch]);
    expect((yield* Effect.flip(get())).message).toContain('checked out in another folder');
    expect(yield* runGit(main, ['branch', '--list', branch])).toBe('');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
