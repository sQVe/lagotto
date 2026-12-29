import { it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import { TestClock } from 'effect/testing';
import { expect } from 'vitest';

import { remoteReader } from '../../src/app/t3/remotes.ts';
import { runGit } from '../runGit.ts';
import { platform } from './startLagotto.ts';

it.effect('reads the remotes again soon after Git failed', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const repository = (yield* files.makeTempDirectoryScoped()) + '/clone';
    const remotesOf = remoteReader(() => Effect.succeed(true));

    expect(yield* remotesOf(repository + '/.git')).toEqual([]);

    yield* files.makeDirectory(repository);
    yield* runGit(repository, ['init', '--quiet']);
    yield* runGit(repository, ['remote', 'add', 'origin', 'https://example.com/lagotto.git']);
    yield* TestClock.adjust('3 seconds');
    expect(yield* remotesOf(repository + '/.git')).toEqual(['example.com/lagotto']);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);
