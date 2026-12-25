import { Buffer } from 'node:buffer';

const escapes = new Map([
  ['\u0007', '\\a'],
  ['\b', '\\b'],
  ['\t', '\\t'],
  ['\n', '\\n'],
  ['\v', '\\v'],
  ['\f', '\\f'],
  ['\r', '\\r'],
  ['"', '\\"'],
  ['\\', '\\\\'],
]);

const octal = 8;
const octalLength = 3;

const quoteByte = (byte: number) => {
  const character = String.fromCharCode(byte);
  const code = '\\' + byte.toString(octal).padStart(octalLength, '0');

  return escapes.get(character) ?? (/[ -~]/u.test(character) ? character : code);
};

/** Writes a name as Git does in a diff, so a mark still counts once Git tracks the file. */
const quoteName = (name: string) => {
  const quoted = Array.from(Buffer.from(name), quoteByte).join('');

  return quoted === name ? name : '"' + quoted + '"';
};

/**
 * Stands in for an untracked file that cannot be read.
 * src/ui/DiffView/pages/pageRenderer/summary.ts looks for the words.
 */
export const unreadablePatch = (path: string): Buffer =>
  Buffer.from(
    `diff --git ${quoteName('a/' + path)} ${quoteName('b/' + path)}\nThis file cannot be read.\n`,
    'latin1',
  );

// Git's no-index comparison treats a directory symlink as a directory and looks for a child named null.
export const linkPatch = (path: string, target: Buffer): Buffer => {
  // A target need not be UTF-8, and this keeps every byte. The names are plain ASCII once quoted.
  const link = target.toString('latin1');
  const source = quoteName('a/' + path);
  const destination = quoteName('b/' + path);
  const rows = link.split('\n');
  const ending = link.endsWith('\n') ? '' : '\\ No newline at end of file\n';

  if (!ending) {
    rows.pop();
  }

  const body = rows.map((row) => '+' + row + '\n').join('');

  return Buffer.from(
    `diff --git ${source} ${destination}\nnew file mode 120000\n--- /dev/null\n+++ ${destination}\n@@ -0,0 +1,${rows.length} @@\n${body}${ending}`,
    'latin1',
  );
};
