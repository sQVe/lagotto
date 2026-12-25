import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import { expect } from 'vitest';

import { readReview } from '../src/core/git/git.ts';
import { runGit } from './runGit.ts';

// The review reads Git with the user's configuration, so keep a developer's settings out.
process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

it.effect('finds edits that replaced the same words, in the files it is given', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();

    const write = (texts: Readonly<Record<string, string>>) =>
      Effect.forEach(Object.entries(texts), ([name, text]) =>
        files.writeFileString(root + '/' + name, text + '\n'),
      );

    yield* runGit(root, ['init', '-q', '-b', 'main']);
    yield* runGit(root, ['config', 'user.name', 'Lagotto']);
    yield* runGit(root, ['config', 'user.email', 'fixture@example.invalid']);
    yield* runGit(root, ['config', 'commit.gpgSign', 'false']);
    yield* write({ 'a.ts': 'save(30);', 'b.ts': 'load(30);', 'c.ts': 'wait(30);' });
    yield* runGit(root, ['add', '.']);
    yield* runGit(root, ['commit', '-qm', 'Base']);
    yield* runGit(root, ['switch', '-qc', 'feature']);
    yield* write({ 'a.ts': 'save(limit);', 'b.ts': 'load(limit);', 'c.ts': 'wait(5);' });
    yield* write({ 'new.ts': 'rest(limit);' });

    const review = yield* readReview(root);
    const indexOf = (name: string) => review.files.findIndex(({ path }) => path === name);
    const lines = { old: [], new: [[1, 1]] } as const;

    const find = (names: readonly string[]) =>
      review.findSimilar({ index: indexOf('a.ts'), lines, files: names.map(indexOf), quiet: [] });

    expect(yield* find(['a.ts', 'b.ts', 'c.ts', 'new.ts'])).toEqual({
      swap: { from: '30', to: 'limit' },
      same: [{ file: indexOf('b.ts'), line: 1, excerpt: ['load(', 'limit', ');'] }],
      other: [{ file: indexOf('c.ts'), line: 1, excerpt: ['wait(', '5', ');'] }],
      more: false,
    });

    expect(yield* find(['a.ts', 'b.ts'])).toMatchObject({ other: [] });
  }).pipe(Effect.provide(NodeServices.layer)),
);
