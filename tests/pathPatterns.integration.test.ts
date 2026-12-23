import { NodeServices } from '@effect/platform-node';
import { layer } from '@effect/vitest';
import { Context, Effect, FileSystem, Layer, Schema, Stream } from 'effect';
import { ChildProcess } from 'effect/process';
import { expect } from 'vitest';

import { gitEnvironment } from '../src/core/gitEnvironment.ts';
import { pathMatcher, patternFor, patternsIn } from '../src/core/pathPatterns/pathPatterns.ts';

process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';

const paths = [
  'a',
  'b.snap',
  'docs/guide.md',
  'docs/api/index.md',
  'src/docs/note.md',
  'src/docs',
  'src/ui/view.ts',
  'src/ui/view.test.ts',
  'src/ui/view.test.ts.snap',
  'src/a/b/c/deep.ts',
  'app/[id]/page.tsx',
  'app/i/page.tsx',
  'src/#note#',
  '#top',
  '!top',
  '#docs/a.md',
  '!docs/a.md',
  'with space ',
  'with,comma',
  String.raw`back\slash`,
  '*star',
  'xyz-1',
  'xyz-a',
  'x]z',
];

const askGit = Effect.fn('askGit')(function* (root: string, patterns: readonly string[]) {
  const files = yield* FileSystem.FileSystem;

  yield* files.writeFileString(root + '/.gitignore', patterns.join('\n') + '\n');

  const asked = paths.map((path) => path + '\0').join('');
  const stdin = Stream.make(asked).pipe(Stream.encodeText);
  const args = ['-C', root, 'check-ignore', '--no-index', '-z', '--stdin'];
  const child = yield* ChildProcess.make('git', args, { ...gitEnvironment, stdin });

  const output = yield* child.stdout.pipe(Stream.decodeText, Stream.mkString);
  const code = yield* child.exitCode;

  // Git answers 1 when nothing matches.
  if (code > 1) {
    return yield* Effect.die('git check-ignore failed');
  }

  return output.split('\0').filter(Boolean);
});

const makeRepository = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const root = yield* files.makeTempDirectoryScoped();
  const child = yield* ChildProcess.make('git', ['init', '-q', root], gitEnvironment);

  if ((yield* child.exitCode) !== 0) {
    return yield* Effect.die('git init failed');
  }

  return root;
});

const lists = [
  '*.snap, docs/',
  '/docs/',
  'docs',
  'src/docs',
  'src/docs/',
  'src/*.ts',
  'src/**/*.ts',
  '**/docs',
  '**/ui/*.ts',
  'src/**',
  'src/**/',
  '/**',
  '**',
  '*/',
  'src/*',
  'src/a**/c',
  'src/**/b/**/deep.ts',
  '*.ts, !view.ts',
  'src/ui/, !src/ui/view.ts',
  'src/ui/*, !src/ui/view.ts',
  'xyz-[0-9]',
  'xyz-[!0-9]',
  'xyz-[^a-c]',
  'xyz-[z-a]',
  'x[]]z',
  'x[]-]z',
  'xyz-[a',
  'xyz?1',
  'src?docs',
  String.raw`app/\[id]/`,
  'app/[id]/',
  '#top',
  String.raw`\#top, \!top, \*star`,
  String.raw`back\\slash`,
  String.raw`with\ space\ `,
  'with space ',
  'trailing\\',
  '//',
  '/',
  '!',
  'a//b',
  '[[:alpha:]][[:lower:]]?-[[:digit:]]',
  '[^[:alnum:]]*',
  '[[:unknown:]]*',
  'src/***/view.ts',
  'xyz-[!-0-9]',
];

const pieces = ['a', 'b', 'src', 'ui', 'docs', '*', '**', '?', '/', '.ts', '[a-z]'] as const;

class Repository extends Context.Service<Repository, string>()('Repository') {}

const repository = Layer.effect(Repository, makeRepository).pipe(
  Layer.provideMerge(NodeServices.layer),
);

// A new repository for each pattern takes longer than all the rest.
layer(repository)((it) => {
  it.effect.each(lists)('finds for %s what Git ignores', (list) =>
    Effect.gen(function* () {
      const patterns = patternsIn(list);
      const ignored = yield* askGit(yield* Repository, patterns);

      expect(paths.filter(pathMatcher(patterns))).toEqual(ignored);
    }).pipe(Effect.scoped),
  );

  it.effect.prop(
    'finds for any pattern what Git ignores',
    [Schema.Array(Schema.Literals(pieces))],
    ([made]) =>
      Effect.gen(function* () {
        const patterns = patternsIn(made.join(''));
        const ignored = yield* askGit(yield* Repository, patterns);

        expect(paths.filter(pathMatcher(patterns))).toEqual(ignored);
      }).pipe(Effect.scoped),
  );

  it.effect('hides one path by the pattern made for it, also for Git', () =>
    Effect.gen(function* () {
      const root = yield* Repository;

      // This one is a folder of another file too, and a pattern cannot tell them apart.
      for (const path of paths.filter((other) => other !== 'src/docs')) {
        const patterns = patternsIn(patternFor(path));

        expect(paths.filter(pathMatcher(patterns))).toEqual([path]);
        expect(yield* askGit(root, patterns)).toEqual([path]);
      }
    }).pipe(Effect.scoped),
  );
});
