import { tmpdir } from 'node:os';

import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import { expect } from 'vitest';

import { createFixture } from '../../../scripts/fixture.ts';
import { runGit } from '../../../tests/runGit.ts';
import { readReview } from './git.ts';

// Keeps the settings of this computer out of what the review reads.
process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

it.effect.each(['a folder of its own', 'another repository', 'a folder beside its Git folder'])(
  'opens a repository whose files are in %s',
  (where) =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const root = yield* files.makeTempDirectoryScoped();
      yield* createFixture(root);
      const picture = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
      yield* files.writeFile(root + '/new.png', picture);
      const rules = 'guide.md linguist-generated\n*.ts ident\n';
      yield* files.writeFileString(root + '/.gitattributes', rules);
      yield* files.writeFileString(root + '/src/main.ts', 'run(); // $Id: hidden() $\n');
      const usual = yield* readReview(root);

      const names = yield* files.readDirectory(root);
      const place = where === 'a folder beside its Git folder' ? { directory: root } : {};
      const elsewhere = yield* files.makeTempDirectoryScoped(place);

      if (where === 'another repository') {
        yield* runGit(elsewhere, ['init', '--quiet']);
      }

      for (const name of names) {
        if (name !== '.git') {
          yield* files.rename(root + '/' + name, elsewhere + '/' + name);
        }
      }

      yield* runGit(root, ['config', 'core.worktree', elsewhere]);
      const review = yield* readReview(root);

      expect(review.branch).toBe('feature');
      expect(review.root).toBe(elsewhere);
      expect(review.place).toEqual(usual.place);
      expect(review.files).toEqual(usual.files);
      expect(yield* review.readWhole).toEqual(yield* usual.readWhole);
      expect(yield* review.findChanges).toEqual({ files: [], added: 0 });

      const added = review.files.findIndex((file) => file.path === 'new.png');

      expect(yield* review.readPicture(added, 'after')).toEqual(
        yield* usual.readPicture(added, 'after'),
      );

      yield* files.writeFileString(elsewhere + '/later.txt', 'Later\n');
      expect(yield* review.findChanges).toEqual({ files: [], added: 1 });
    }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect('says when the temporary folder is among files that are elsewhere', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const root = yield* files.makeTempDirectoryScoped();
    yield* createFixture(root);
    yield* runGit(root, ['config', 'core.worktree', yield* files.realPath(tmpdir())]);

    expect((yield* Effect.flip(readReview(root))).message).toContain('Set TMPDIR to a folder');
  }).pipe(Effect.provide(NodeServices.layer)),
);
