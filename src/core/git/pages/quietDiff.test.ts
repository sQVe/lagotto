import { Buffer } from 'node:buffer';

import { NodeServices } from '@effect/platform-node';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';

import { indexPatch } from './pages.ts';
import type { PatchIndex } from './pages.ts';
import { addQuiet } from './quietDiff.ts';

const header = 'diff --git a/a.ts b/a.ts\nindex 1111..2222 100644\n';
const binary = 'Binary files a/a.ts and b/a.ts differ\n';

const names = [':100644 100644 1111 2222 M', 'a.ts'];

const indexOf = (patch: string, listed?: string[]) => {
  const index: PatchIndex = { files: [], slices: [] };
  const parser = indexPatch(listed, index.files, index.slices, 0);

  parser.push(Buffer.from(patch));
  parser.finish();

  return index;
};

it.effect('shows the whole diff when the other one only says that the file is binary', () =>
  Effect.gen(function* () {
    const files = yield* FileSystem.FileSystem;
    const path = yield* files.makeTempFileScoped();
    const readings = [];

    for (const body of ['-a\n-b\n+  a\n+c\n', '-a\n-b\n+  a\n+  b\n']) {
      const patch = header + '@@ -1,2 +1,2 @@\n' + body;

      yield* files.writeFileString(path, patch);

      const file = yield* files.open(path);
      const { files: entries, slices } = indexOf(patch, names);

      yield* addQuiet(entries, indexOf(header + binary), { slices, fileOf: () => file });
      readings.push(entries[0]?.quiet !== undefined);
    }

    expect(readings).toEqual([false, true]);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
