import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import { expect } from 'vitest';

import { host } from '../../src/app/host.ts';
import type { Marks } from '../../src/core/review.ts';
import { makeFolders } from '../hosts/makeFolders.ts';
import { windowsOf } from '../hosts/windowsOf.ts';
import { runGit } from '../runGit.ts';

process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

const code = (extra: string) =>
  Array.from({ length: 30 }, (_, index) => 'line ' + (index + 1)).join('\n') + '\n' + extra;

const onLine = (id: string, index: number, line: number) =>
  ({
    kind: 'lines',
    id,
    index,
    text: 'Why?',
    lines: { old: [[line, line]], new: [] },
    under: 'old',
  }) as const;

const partOf = ({ parts }: typeof Marks.Type) => parts.map(({ lines, left }) => [lines, left]);

it.live(
  'shows a comment on a deleted file that nobody touched since, at its line',
  () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const root = yield* files.makeTempDirectoryScoped();

      yield* runGit(root, ['init', '-q', '-b', 'main']);
      yield* files.writeFileString(root + '/gone.ts', code(''));
      yield* files.writeFileString(root + '/kept.ts', code(''));
      yield* runGit(root, ['add', '.']);
      yield* runGit(root, ['commit', '-qm', 'Base']);
      yield* runGit(root, ['switch', '-qc', 'feature']);
      yield* files.remove(root + '/gone.ts');
      yield* files.writeFileString(root + '/kept.ts', code('mine\n'));

      const inWindow = windowsOf(yield* host(root, yield* makeFolders));

      yield* inWindow((client) =>
        Effect.gen(function* () {
          const { review } = yield* client.readReview({});

          const asked = [
            onLine(
              'asked',
              review.files.findIndex(({ status }) => status === 'D'),
              8,
            ),
          ];

          yield* client.saveComments({ comments: asked });
          yield* client.noteCopy({ comments: asked });
        }),
      );

      yield* files.writeFileString(root + '/kept.ts', code('mine\nagent\n'));

      yield* inWindow((whole) =>
        Effect.gen(function* () {
          const { review } = yield* whole.readReview({});
          const { id } = review;
          const inWhole = review.files.findIndex(({ status }) => status === 'D');

          yield* inWindow((client) =>
            Effect.gen(function* () {
              const shown = yield* client.showLoaded({ id, view: 'since' });
              const index = shown.review.files.findIndex(({ path }) => path === 'gone.ts');

              expect(shown.review.files[index]).toMatchObject({
                status: 'D',
                commented: [[8, 8]],
                deletions: 0,
              });

              expect(shown.comments.shown).toEqual([onLine('asked', index, 8)]);

              // On screen the code is unchanged, so the window gives its new lines.
              const here = { old: [], new: [[8, 8]] } as const;

              yield* client.saveMarks({ marks: [{ index, viewed: true, lines: here }] });

              yield* client.saveComments({
                comments: [
                  { ...onLine('new', index, 9), lines: { old: [], new: [[9, 9]] }, under: 'new' },
                ],
              });

              const again = yield* client.showLoaded({ id, view: 'since' });

              expect(again.comments.shown).toEqual([
                onLine('asked', index, 8),
                onLine('new', index, 9),
              ]);

              expect(partOf(again.marks)).toEqual([[here, 1]]);
            }),
          );

          const after = yield* whole.showLoaded({ id, view: 'whole' });

          expect(partOf(after.marks)).toEqual([[{ old: [[8, 8]], new: [] }, 29]]);

          expect(after.comments.shown).toEqual([
            onLine('asked', inWhole, 8),
            onLine('new', inWhole, 9),
          ]);
        }),
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  15_000,
);
