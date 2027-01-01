import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import { expect } from 'vitest';

import { runGit } from '../../../../tests/runGit.ts';
import { findNewer, takePushed } from './takePushed.ts';

process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

const branch = 'feat/queue';

/** Two clones on the same branch. One of them is on another computer. */
const start = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const top = yield* files.realPath(yield* files.makeTempDirectoryScoped());
  const [origin, there, folder] = [top + '/origin.git', top + '/there', top + '/here'];

  const push = Effect.fnUntraced(function* (text: string) {
    yield* files.writeFileString(there + '/queue.ts', text);
    yield* runGit(there, ['add', '.']);
    yield* runGit(there, ['commit', '-qm', text]);
    yield* runGit(there, ['push', '-q', '--force', 'origin', 'HEAD']);

    return yield* runGit(there, ['rev-parse', 'HEAD']);
  });

  yield* runGit(top, ['init', '-q', '--bare', '-b', branch, origin]);
  yield* runGit(top, ['init', '-q', '-b', branch, there]);
  yield* runGit(there, ['remote', 'add', 'origin', origin]);
  yield* push('one');
  yield* runGit(top, ['clone', '-q', origin, folder]);
  yield* runGit(folder, ['remote', 'set-url', 'origin', 'git@example.com:acme/shop.git']);

  yield* runGit(folder, [
    'config',
    'url.' + origin + '.insteadOf',
    'git@example.com:acme/shop.git',
  ]);

  const pushed = { folder, repository: folder + '/.git', remote: 'example.com/acme/shop', branch };

  const look = Effect.all([
    runGit(folder, ['for-each-ref']),
    runGit(folder, ['symbolic-ref', 'HEAD']),
    runGit(folder, ['status', '--porcelain', '--untracked-files=all']),
    files.readFileString(folder + '/queue.ts'),
  ]);

  /** Runs a command while Git fetches, which comes after it asked the remote. */
  const duringFetch = Effect.fnUntraced(function* (command: string) {
    const script = top + '/upload-pack';
    const asked = top + '/asked';
    const act = `unset GIT_DIR; ${command}`;

    yield* files.writeFileString(
      script,
      `#!/bin/sh\nif [ -e ${asked} ]; then (${act}) >/dev/null 2>&1; fi\ntouch ${asked}\nexec git-upload-pack "$@"\n`,
    );

    yield* files.chmod(script, 0o755);
    yield* runGit(folder, ['config', 'remote.origin.uploadpack', script]);
  });

  return { duringFetch, files, folder, look, push, pushed, there };
});

it.live('finds what was pushed without writing, and then takes it in', () =>
  Effect.gen(function* () {
    const { files, folder, look, push, pushed } = yield* start;

    expect(yield* findNewer(pushed)).toBeUndefined();

    const newest = yield* push('two');
    const before = yield* look;
    const tracked = yield* runGit(folder, ['rev-parse', 'origin/' + branch]);

    expect(yield* findNewer(pushed)).toBe(newest);
    expect(yield* look).toEqual(before);
    expect(yield* runGit(folder, ['rev-parse', 'origin/' + branch])).toBe(tracked);

    yield* takePushed(pushed);
    expect(yield* runGit(folder, ['rev-parse', branch])).toBe(newest);
    expect(yield* files.readFileString(folder + '/queue.ts')).toBe('two');
    expect(yield* runGit(folder, ['status', '--porcelain'])).toBe('');
    expect(yield* findNewer(pushed)).toBeUndefined();
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live.each([
  ['an edit', 'not committed', ['queue.ts'], false],
  ['a new file', 'not committed', ['new.ts'], false],
  ['a commit', 'commits here', ['new.ts'], true],
] as const)('leaves %s that is only here alone', ([, why, [name], isCommitted]) =>
  Effect.gen(function* () {
    const { files, folder, look, push, pushed } = yield* start;

    yield* files.writeFileString(folder + '/' + name, 'own');

    if (isCommitted) {
      yield* runGit(folder, ['add', '.']);
      yield* runGit(folder, ['commit', '-qm', 'own']);
    }

    yield* push('two');

    const before = yield* look;
    const { message } = yield* Effect.flip(takePushed(pushed));

    expect(message).toContain(why);
    expect(message).toContain('stay as they are');
    expect(yield* look).toEqual(before);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('leaves commits alone that the pushed branch no longer has', () =>
  Effect.gen(function* () {
    const { look, push, pushed, there } = yield* start;

    yield* runGit(there, ['commit', '-q', '--amend', '-m', 'other']);
    yield* push('two');

    const before = yield* look;

    expect((yield* Effect.flip(takePushed(pushed))).message).toContain('commits here');
    expect(yield* look).toEqual(before);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('leaves another branch alone that is checked out by now', () =>
  Effect.gen(function* () {
    const { folder, look, push, pushed } = yield* start;

    yield* runGit(folder, ['switch', '-qc', 'other']);
    yield* push('two');

    const before = yield* look;

    yield* takePushed(pushed);
    expect(yield* look).toEqual(before);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('moves no other branch that is checked out during the fetch', () =>
  Effect.gen(function* () {
    const { duringFetch, folder, push, pushed } = yield* start;
    const before = yield* runGit(folder, ['rev-parse', branch]);

    yield* push('two');
    yield* duringFetch(`git -C ${folder} switch -qc other`);
    yield* takePushed(pushed);

    expect(yield* runGit(folder, ['branch', '--show-current'])).toBe('other');
    expect(yield* runGit(folder, ['rev-parse', 'other'])).toBe(before);
    expect(yield* runGit(folder, ['rev-parse', branch])).toBe(before);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('leaves a file alone that is made during the fetch', () =>
  Effect.gen(function* () {
    const { duringFetch, folder, push, pushed } = yield* start;
    const before = yield* runGit(folder, ['rev-parse', branch]);

    yield* push('two');
    yield* duringFetch(`echo own > ${folder}/own.txt`);

    expect((yield* Effect.flip(takePushed(pushed))).message).toContain('not committed');
    expect(yield* runGit(folder, ['rev-parse', branch])).toBe(before);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('moves the branch also when its settings ask for another merge', () =>
  Effect.gen(function* () {
    const { folder, push, pushed } = yield* start;
    const newest = yield* push('two');

    yield* runGit(folder, ['config', 'branch.' + branch + '.mergeOptions', '--squash']);
    yield* takePushed(pushed);
    expect(yield* runGit(folder, ['rev-parse', 'HEAD'])).toBe(newest);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('never says that all is as it was when Git stops halfway', () =>
  Effect.gen(function* () {
    const { files, folder, push, pushed } = yield* start;

    yield* push('two');
    yield* files.writeFileString(folder + '/.git/refs/heads/' + branch + '.lock', '');

    const { message } = yield* Effect.flip(takePushed(pushed));

    expect(message).toContain('git status');
    expect(message).not.toContain('stay as they are');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('never replaces a file that Git ignores here', () =>
  Effect.gen(function* () {
    const { files, folder, push, pushed, there } = yield* start;

    yield* files.writeFileString(folder + '/.git/info/exclude', 'private.txt');
    yield* files.writeFileString(folder + '/private.txt', 'own');
    yield* files.writeFileString(there + '/private.txt', 'theirs');
    yield* push('two');

    const before = yield* runGit(folder, ['rev-parse', 'HEAD']);

    expect((yield* Effect.flip(takePushed(pushed))).message).toContain('could not move');
    expect(yield* files.readFileString(folder + '/private.txt')).toBe('own');
    expect(yield* runGit(folder, ['rev-parse', 'HEAD'])).toBe(before);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('moves no other branch that is checked out while Git looks for changes', () =>
  Effect.gen(function* () {
    const { files, folder, push, pushed } = yield* start;
    const before = yield* runGit(folder, ['rev-parse', branch]);
    const act = `git -C ${folder} symbolic-ref HEAD refs/heads/other`;

    yield* push('two');
    yield* runGit(folder, ['branch', 'other']);
    yield* runGit(folder, ['config', 'filter.acts.clean', `(unset GIT_DIR; ${act}); cat`]);
    yield* files.writeFileString(folder + '/.git/info/attributes', '*.ts filter=acts');
    // Git only runs the filter for a file that looks touched.
    yield* files.utimes(folder + '/queue.ts', 1, 1);
    yield* takePushed(pushed);

    expect(yield* runGit(folder, ['branch', '--show-current'])).toBe('other');
    expect(yield* runGit(folder, ['rev-parse', 'other'])).toBe(before);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
