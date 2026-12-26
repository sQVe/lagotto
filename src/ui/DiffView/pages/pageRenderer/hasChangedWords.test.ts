import { parsePatchFiles } from '@pierre/diffs';
import { expect, test } from 'vitest';

import { hasChangedWords } from './hasChangedWords.ts';

const header = 'diff --git a/file.ts b/file.ts\n';

test.each([
  ['a changed file', '--- a/file.ts\n+++ b/file.ts\n@@ -1 +1 @@\n-old\n+new\n', true],
  [
    'a new file',
    'new file mode 100644\n--- /dev/null\n+++ b/file.ts\n@@ -0,0 +1 @@\n+new\n',
    false,
  ],
  [
    'a removed file',
    'deleted file mode 100644\n--- a/file.ts\n+++ /dev/null\n@@ -1 +0,0 @@\n-old\n',
    false,
  ],
  ['unchanged lines', '--- a/file.ts\n+++ b/file.ts\n@@ -1 +1 @@\n same\n', false],
])('decides whether %s gets marks', (_name, patch, marked) => {
  const [diff] = parsePatchFiles(header + patch).flatMap(({ files }) => files);

  expect(diff && hasChangedWords(diff)).toBe(marked);
});
