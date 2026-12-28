import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { ConfigProvider, Effect, FileSystem, Schedule } from 'effect';
import { expect } from 'vitest';

import { startEditor } from '../src/core/editor/start.ts';

/** The folders with programs such as mv, which are not in /usr/bin on every machine. */
const ownPath = `PATH='${process.env.PATH ?? ''}'`;

/** Writes down its arguments, one after each NUL, and then its folder. */
const recorder = `#!/bin/sh
${ownPath}
for argument in "$@"; do printf '%s\\0' "$argument"; done > "$0.part"
pwd >> "$0.part"
mv "$0.part" "$0.out"
`;

const prepare = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const folder = yield* files.realPath(yield* files.makeTempDirectoryScoped());
  const root = folder + '/checkout';
  const tools = folder + '/tools';

  yield* files.makeDirectory(root + '/bin', { recursive: true });
  yield* files.makeDirectory(tools);

  const write = Effect.fn('write')(function* (path: string, script: string) {
    yield* files.writeFileString(path, script);
    yield* files.chmod(path, 0o755);
  });

  yield* write(tools + '/recorder', recorder);
  yield* files.writeFileString(root + '/three.ts', 'one\ntwo\nthree\n');

  const recorded = files.readFileString(tools + '/recorder.out').pipe(
    Effect.retry({ times: 40, schedule: Schedule.spaced('50 millis') }),
    Effect.map((text) => text.split('\0')),
  );

  const folders = `bin:${root}/bin:${tools}:/usr/bin:/bin`;

  const start = (command: string, path = 'three.ts', line = 2, searched = folders) =>
    startEditor({ command, root, path, line }).pipe(
      Effect.provideService(
        ConfigProvider.ConfigProvider,
        ConfigProvider.fromUnknown({ PATH: searched }),
      ),
    );

  return { files, root, tools, write, recorded, start };
});

it.live.each([
  'two words.ts',
  `it's "quoted".ts`,
  '$(touch pwned) `touch pwned`; touch pwned.ts',
  'line\nbreak.ts',
  '-c.ts',
  '{line}.ts',
])('hands over the file name %j as it is, and runs nothing in it', (name) =>
  Effect.gen(function* () {
    const { files, root, recorded, start } = yield* prepare;

    yield* files.writeFileString(root + '/' + name, 'one\ntwo\n');
    yield* start('recorder +{line} {file}', name);
    expect(yield* recorded).toEqual(['+2', root + '/' + name, root + '\n']);

    expect((yield* files.readDirectory(root)).toSorted()).toEqual(
      [name, 'bin', 'three.ts'].toSorted(),
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live.each([
  ['one\ntwo\nthree\n', 9, '3'],
  ['one\ntwo\nthree', 9, '3'],
  ['one\ntwo\nthree\n', 3, '3'],
  ['', 9, '1'],
] as const)('goes to the last line of %j at most', ([text, line, expected]) =>
  Effect.gen(function* () {
    const { files, root, recorded, start } = yield* prepare;

    yield* files.writeFileString(root + '/three.ts', text);
    yield* start('recorder {line} {file}', 'three.ts', line);
    expect((yield* recorded)[0]).toBe(expected);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('never runs a program from inside the checkout', () =>
  Effect.gen(function* () {
    const { files, root, tools, write, recorded, start } = yield* prepare;
    const own = root + '/bin/recorder';
    const message = (command: string) => Effect.map(Effect.flip(start(command)), (e) => e.message);
    const missing = 'Cannot find the program “mine”. Check the editor command in Settings.';

    yield* write(own, recorder);
    yield* files.symlink(own, tools + '/mine');
    yield* start('recorder {file}');
    expect((yield* recorded)[0]).toBe(root + '/three.ts');

    expect(yield* message(own + ' {file}')).toContain('is in the repository');
    expect(yield* message('mine {file}')).toBe(missing);
    expect(yield* files.exists(own + '.out')).toBe(false);

    // A link there can lead to any program, such as a shell.
    yield* files.symlink('/bin/sh', root + '/bin/shell');
    expect(yield* message(root + '/bin/shell {file}')).toContain('Lagotto');
    yield* files.remove(tools + '/mine');
    yield* files.symlink('/bin/sh', root + '/bin/mine');
    expect(yield* message('mine {file}')).toBe(missing);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('starts programs that find no others in the checkout', () =>
  Effect.gen(function* () {
    const { files, root, tools, write, start } = yield* prepare;

    yield* write(tools + '/wrapper', '#!/bin/sh\necho "$PATH" > "$0.out"\n');
    yield* start('wrapper {file}');
    expect(yield* files.readFileString(tools + '/wrapper.out')).toBe(tools + ':/usr/bin:/bin\n');
    yield* start(tools + '/wrapper {file}', 'three.ts', 1, `bin:${root}/bin`);
    expect(yield* files.readFileString(tools + '/wrapper.out')).toBe('/usr/bin:/bin\n');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('says what went wrong', () =>
  Effect.gen(function* () {
    const { files, root, tools, write, start } = yield* prepare;

    const say = (command: string, path?: string) =>
      Effect.flip(start(command, path)).pipe(Effect.map(({ message }) => message));

    yield* write(tools + '/fails', '#!/bin/sh\nexit 3\n');
    yield* write(tools + '/killed', '#!/bin/sh\nkill -9 $$\n');
    yield* write(tools + '/broken', '#!/does/not/exist\n');

    const check = '. Check the editor command in Settings.';

    expect(yield* say('fails {file}')).toBe('“fails” stopped with code 3' + check);
    expect(yield* say('killed {file}')).toBe('“killed” was stopped' + check);
    expect(yield* say('broken {file}')).toBe('“broken” did not start' + check);
    yield* files.symlink('/dev/zero', root + '/endless');

    expect(yield* say('recorder {file}', 'endless')).toContain('is not in the working tree');
    expect(yield* say('recorder {file}', 'gone.ts')).toBe('“gone.ts” is not in the working tree.');

    expect(yield* say('')).toBe(
      'Change the editor command in Settings. Start with the program to run.',
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('leaves the editor open', () =>
  Effect.gen(function* () {
    const { files, tools, write, start } = yield* prepare;

    yield* write(tools + '/slow', `#!/bin/sh\n${ownPath}\nsleep 2\necho done > "$0.out"\n`);
    yield* Effect.scoped(start('slow {file}'));
    expect(yield* files.exists(tools + '/slow.out')).toBe(false);

    const text = yield* files
      .readFileString(tools + '/slow.out')
      .pipe(Effect.retry({ times: 60, schedule: Schedule.spaced('50 millis') }));

    expect(text).toBe('done\n');
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
