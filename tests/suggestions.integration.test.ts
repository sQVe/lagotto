import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { ConfigProvider, Effect, Fiber, FileSystem, Schedule } from 'effect';
import { expect } from 'vitest';

import { readReview } from '../src/core/git/git.ts';
import { suggestFiles } from '../src/core/suggestions/suggestions.ts';
import { runGit } from './runGit.ts';

// The review reads Git with the user's configuration, so keep a developer's settings out.
process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

/** Stands in for Claude Code. Writes down how it was started and says what is in a file. */
const agent = `#!/bin/sh
here=$(dirname "$0")
printf '%s\\n' "$@" > "$here/arguments"
pwd > "$here/folder"
env > "$here/environment"
cat > "$here/question"
cat "$here/answer"
`;

const started = { type: 'system', subtype: 'init', apiKeySource: 'none' };

const claimed = {
  path: 'queue.ts',
  reason: 'Adds a limit that main.ts:9 passes on',
  quote: 'export const take = (limit: number) => limit;',
  elsewhere: { path: 'main.ts', line: 9, text: 'take(5);' },
};

const outside = (path: string) => ({ path, line: 1, text: 'secret words' });

const prepare = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const folder = yield* files.realPath(yield* files.makeTempDirectoryScoped());
  const root = folder + '/checkout';
  const tools = folder + '/tools';
  const write = (name: string, text: string) => files.writeFileString(root + '/' + name, text);

  yield* files.makeDirectory(root);
  yield* files.makeDirectory(tools);
  yield* runGit(root, ['init', '-q', '-b', 'main']);
  yield* write('main.ts', "import { take } from './queue.ts';\n\ntake(5);\n");
  yield* write('queue.ts', 'export const take = () => 1;\n');
  yield* write('other.ts', 'export const other = 1;\n');
  yield* runGit(root, ['add', '.']);
  yield* runGit(root, ['commit', '-qm', 'Base']);
  yield* runGit(root, ['switch', '-qc', 'feature']);
  yield* write('queue.ts', 'export const take = (limit: number) => limit;\n');
  yield* write('other.ts', 'export const other = 2;\n');
  yield* write('pnpm-lock.yaml', 'lockfileVersion: 9\n');

  const install = Effect.fn('install')(function* (script: string) {
    yield* files.writeFileString(tools + '/claude', script);
    yield* files.chmod(tools + '/claude', 0o755);
  });

  const say = (...messages: readonly object[]) => {
    const lines = messages.map((message) => JSON.stringify(message) + '\n');

    return files.writeFileString(tools + '/answer', lines.join(''));
  };

  const answer = (...claims: readonly unknown[]) =>
    say(started, { type: 'result', is_error: false, structured_output: { files: claims } });

  yield* install(agent);

  const review = yield* readReview(root);
  const all = Array.from(review.files.keys());
  const searched = ConfigProvider.fromUnknown({ PATH: tools + ':/usr/bin:/bin' });

  const suggest = (indices: readonly number[] = all) =>
    suggestFiles(review, indices).pipe(
      Effect.provideService(ConfigProvider.ConfigProvider, searched),
    );

  const indexOf = (path: string) => review.files.findIndex((file) => file.path === path);
  const recorded = (name: string) => files.readFileString(tools + '/' + name);

  return { files, root, tools, write, install, say, answer, suggest, indexOf, recorded };
});

it.live('suggests a file with its reason and the line elsewhere', () =>
  Effect.gen(function* () {
    const { answer, suggest, indexOf } = yield* prepare;

    yield* answer(claimed);

    expect(yield* suggest()).toEqual([
      {
        index: indexOf('queue.ts'),
        reason: 'Adds a limit that main.ts passes on',
        quote: claimed.quote,
        elsewhere: { path: 'main.ts', line: 3, text: 'take(5);' },
      },
    ]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

const other = { path: 'other.ts', reason: 'Raises it to 2', quote: 'export const other = 2;' };

it.live.each([
  ['a file that does not exist', { ...claimed, path: 'gone.ts' }],
  ['a file that did not change', { ...claimed, path: 'main.ts', quote: 'take(5);' }],
  ['a made-up quote', { ...claimed, quote: 'export const take = (most: number) => most;' }],
  ['a made-up line elsewhere', { ...claimed, elsewhere: { ...claimed.elsewhere, text: 'go(5);' } }],
  ['a file elsewhere outside the checkout', { ...claimed, elsewhere: outside('../secret.ts') }],
  ['a file elsewhere at a full path', { ...claimed, elsewhere: outside('/etc/hostname') }],
  ['a reason about a file that it does not quote', { ...claimed, elsewhere: undefined }],
  ['a claim of another shape', { path: 'queue.ts' }],
] as const)('leaves out %s and keeps the others', ([, wrong]) =>
  Effect.gen(function* () {
    const { answer, suggest, indexOf } = yield* prepare;

    yield* answer(wrong, other);

    expect((yield* suggest()).map(({ index }) => index)).toEqual([indexOf('other.ts')]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('keeps the order of the agent, and the first reason for a file', () =>
  Effect.gen(function* () {
    const { answer, suggest, indexOf } = yield* prepare;

    yield* answer(claimed, other, { ...claimed, reason: 'Takes a limit', elsewhere: undefined });

    expect(yield* suggest()).toMatchObject([
      { index: indexOf('queue.ts'), reason: 'Adds a limit that main.ts passes on' },
      { index: indexOf('other.ts') },
    ]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('suggests only files that it was asked about', () =>
  Effect.gen(function* () {
    const { answer, suggest, indexOf, recorded } = yield* prepare;

    yield* answer(other, claimed);
    const found = yield* suggest([indexOf('queue.ts')]);

    expect(found.map(({ index }) => index)).toEqual([indexOf('queue.ts')]);
    expect(yield* recorded('question')).not.toContain('other.ts');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('checks the answer against the review when the working files are newer', () =>
  Effect.gen(function* () {
    const { answer, suggest, write } = yield* prepare;

    yield* write('queue.ts', 'export const take = 3;\n');
    yield* write('main.ts', '');
    yield* answer(claimed, { ...claimed, quote: 'export const take = 3;' });

    expect(yield* suggest()).toMatchObject([{ quote: claimed.quote, elsewhere: { line: 3 } }]);
    expect(yield* suggest()).toHaveLength(1);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('gives the agent the changes, only reading tools and no key', () =>
  Effect.gen(function* () {
    const { root, answer, suggest, recorded } = yield* prepare;

    process.env.ANTHROPIC_API_KEY = 'secret-key';
    yield* answer();

    yield* suggest().pipe(
      Effect.ensuring(Effect.sync(() => Reflect.deleteProperty(process.env, 'ANTHROPIC_API_KEY'))),
    );

    const passed = (yield* recorded('arguments')).split('\n');
    const question = yield* recorded('question');

    expect(yield* recorded('folder')).toBe(root + '\n');
    expect(yield* recorded('environment')).not.toContain('secret-key');
    expect(passed).toEqual(expect.arrayContaining(['--restricted', '--safe-mode']));
    expect(passed[passed.indexOf('--tools') + 1]).toBe('Read,Grep,Glob');
    expect(question).toContain('+export const take = (limit: number) => limit;');
    expect(question).not.toContain('pnpm-lock.yaml');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('does not start the agent without files to read', () =>
  Effect.gen(function* () {
    const { files, tools, suggest, indexOf } = yield* prepare;

    expect(yield* suggest([indexOf('pnpm-lock.yaml')])).toEqual([]);
    expect((yield* Effect.flip(suggest([99]))).message).toBe('Unknown file.');
    expect(yield* files.exists(tools + '/question')).toBe(false);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('names a file whose diff is too large without its lines', () =>
  Effect.gen(function* () {
    const { files, root, tools, write } = yield* prepare;
    const line = 'export const large = "' + 'x'.repeat(500_000) + '";';

    yield* write('large.ts', line + '\n');

    yield* files.writeFileString(
      tools + '/answer',
      JSON.stringify({ type: 'result', is_error: false, structured_output: { files: [] } }),
    );

    const review = yield* readReview(root);
    const searched = ConfigProvider.fromUnknown({ PATH: tools + ':/usr/bin:/bin' });

    yield* suggestFiles(review, Array.from(review.files.keys())).pipe(
      Effect.provideService(ConfigProvider.ConfigProvider, searched),
    );

    const question = yield* files.readFileString(tools + '/question');

    expect(question).toContain('- "large.ts" (1 added, 0 removed. Its diff is too large to show');
    expect(question).toContain('+export const other = 2;');
    expect(question).not.toContain('xxxx');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

const failed = (more: Readonly<Record<string, string | number>>) => ({
  type: 'result',
  is_error: true,
  ...more,
});

it.live.each([
  [
    'is signed out',
    [started, failed({ api_error: 'no_credential', result: 'Not logged in' })],
    'not signed in',
  ],
  ['has an old sign-in', [started, failed({ api_error_status: 401 })], 'not signed in'],
  ['uses an API key', [{ ...started, apiKeySource: 'user' }], 'API key'],
  ['reports a problem', [started, failed({ result: 'Usage limit reached' })], 'Usage limit'],
  ['says nothing', [], 'without an answer'],
  ['answers in another shape', [started, { type: 'result', is_error: false }], 'cannot read'],
] as const)('says what to do when the agent %s', ([, messages, expected]) =>
  Effect.gen(function* () {
    const { say, suggest } = yield* prepare;

    yield* say(...messages);

    expect((yield* Effect.flip(suggest())).message).toContain(expected);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('says so when Claude Code is missing or only in the checkout', () =>
  Effect.gen(function* () {
    const { files, root, tools, suggest } = yield* prepare;

    yield* files.rename(tools + '/claude', root + '/claude');
    yield* files.symlink(root + '/claude', tools + '/claude');

    expect((yield* Effect.flip(suggest())).message).toContain('Claude Code is missing');
    expect(yield* files.exists(root + '/arguments')).toBe(false);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('leaves no process behind when it is stopped', () =>
  Effect.gen(function* () {
    const { files, tools, install, suggest } = yield* prepare;
    const script = '#!/bin/sh\nsleep 60 &\necho $! > "$0.part"\nmv "$0.part" "$0.child"\nwait\n';

    yield* install(script);

    const running = yield* Effect.forkChild(suggest());

    const child = yield* files
      .readFileString(tools + '/claude.child')
      .pipe(Effect.retry({ times: 80, schedule: Schedule.spaced('25 millis') }));

    yield* Fiber.interrupt(running);
    expect(() => process.kill(Number(child), 0)).toThrow('ESRCH');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
