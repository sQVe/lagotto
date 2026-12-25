import { Buffer } from 'node:buffer';

import { expect, it } from 'vitest';

import { versionsIn } from './versions.ts';

it('reads no header as a line when a file changed type', () => {
  const patch = `diff --git a/link b/link
deleted file mode 120000
--- a/link
+++ /dev/null
@@ -1 +0,0 @@
-target
\\ No newline at end of file
diff --git a/link b/link
new file mode 100644
--- /dev/null
+++ b/link
@@ -0,0 +1,2 @@
+one
+two
`;

  expect(versionsIn(Buffer.from(patch))).toEqual({ old: ['target'], new: ['one', 'two'] });
});
