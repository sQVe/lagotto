import { Buffer } from 'node:buffer';
import { chmodSync, mkdirSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';

import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import { expect } from 'vitest';

import { readReview } from '../src/core/git/git.ts';
import { runGit } from './runGit.ts';

// The review reads Git with the user's configuration, so keep a developer's settings out.
process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

/**
 * Git runs this whenever it reads one of the first two files. The Git that writes the review reads
 * them once before it lists all files, and again to compare each. Other files go back to the base
 * when it reads `1st` again.
 */
const undo =
  'if ps -ww -o args= -p $PPID | grep -q -e "--raw -z -p"; then ' +
  'if [ %f = 2nd ]; then touch .git/listed; ' +
  'elif [ -e .git/listed ]; then mv -f .git/base/* .; fi; fi; cat';

/** Makes a branch where every file changed. Names have one character for each byte. */
const makeBranch = Effect.fn('makeBranch')(function* (names: readonly string[]) {
  const files = yield* FileSystem.FileSystem;
  const root = yield* files.makeTempDirectoryScoped();
  const place = (name: string) => Buffer.from(root + '/' + name, 'latin1');
  const all = ['1st', '2nd', ...names];

  yield* runGit(root, ['init', '-q', '-b', 'main']);
  yield* runGit(root, ['config', 'commit.gpgSign', 'false']);

  for (const [index, name] of all.entries()) {
    writeFileSync(place(name), 'Base ' + index + '\n');
  }

  yield* runGit(root, ['add', '.']);
  yield* runGit(root, ['commit', '-qm', 'Base']);

  for (const [index, name] of all.entries()) {
    writeFileSync(place(name), 'Changed ' + index + '\n');
  }

  return { root, place };
});

/** Reads the review while the named files are put back. */
const readWhile = Effect.fn('readWhile')(function* (
  { root, place }: Effect.Success<ReturnType<typeof makeBranch>>,
  undone: readonly (readonly [name: string, text: string])[],
) {
  mkdirSync(root + '/.git/base');

  for (const [name, text] of undone) {
    writeFileSync(place('.git/base/' + name), text);
  }

  writeFileSync(root + '/.git/info/attributes', '1st filter=undo\n2nd filter=undo\n');
  yield* runGit(root, ['config', 'filter.undo.clean', undo]);

  return yield* readReview(root);
});

it.effect('shows the code of each file when others are put back while Git reads', () =>
  Effect.gen(function* () {
    // Git writes every one of these characters in its own way.
    const odd = 'odd \u0007\b\t\n\v\f\r"\\\u007f';
    const branch = yield* makeBranch(['back', 'link', 'mode', 'old', odd, 'plain', 'then back']);
    const { root, place } = branch;

    writeFileSync(place('old'), 'Base 5\n');
    renameSync(place('old'), place('new'));
    yield* runGit(root, ['add', '-A', 'old', 'new']);
    chmodSync(place('mode'), 0o755);
    unlinkSync(place('link'));
    symlinkSync('1st', place('link'));

    const review = yield* readWhile(branch, [
      ['back', 'Base 2\n'],
      ['link', 'Base 3\n'],
      ['mode', 'Base 4\n'],
      ['then back', 'Base 8\n'],
    ]);

    const shown = yield* Effect.forEach(review.files, ({ path, first, pages }) =>
      Effect.gen(function* () {
        const parts = yield* Effect.forEach(pages, (_, part) => review.readPage(first + part));
        const [line] = /^(?:\+Changed|new|rename to) .*$/mu.exec(parts.join('')) ?? [];

        return [path, line] as const;
      }),
    );

    expect(Object.fromEntries(shown)).toEqual({
      '1st': '+Changed 0',
      '2nd': '+Changed 1',
      link: 'new file mode 120000',
      mode: 'new mode 100755',
      new: 'rename to new',
      [odd]: '+Changed 6',
      plain: '+Changed 7',
    });
  }).pipe(Effect.provide(NodeServices.layer)),
);

// Other platforms refuse such names.
it.effect.runIf(process.platform === 'linux')(
  'tells two files apart whose names read the same, when one is put back',
  () =>
    Effect.gen(function* () {
      const branch = yield* makeBranch(['\xe8', '\xe9']);
      const review = yield* readWhile(branch, [['\xe8', 'Base 2\n']]);
      const index = review.files.findIndex(({ path }) => path === '\uFFFD');

      expect(review.files).toHaveLength(3);
      expect(yield* review.readVersions(index)).toEqual({ old: ['Base 3'], new: ['Changed 3'] });
    }).pipe(Effect.provide(NodeServices.layer)),
);
