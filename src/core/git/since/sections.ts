import { Buffer } from 'node:buffer';

/** The id that Git gave to the content of a file, by the name that it wrote. */
export type StandIns = ReadonlyMap<string, string>;

/** The first line of a hunk in both versions, how many lines of each it has, and what is below its header. */
export interface HunkPlaces {
  readonly old: number;
  readonly next: number;
  readonly removed: number;
  readonly added: number;
  readonly heading: string;
  readonly body: Buffer;
}

const section = 'diff --git ';
const nextSection = Buffer.from('\n' + section);
const nextHunk = Buffer.from('\n@@ ');

/** Cuts a patch before the line that starts the diff of each file. No line of code can look like it. */
export const splitPatch = (patch: Buffer): Buffer[] => {
  const sections: Buffer[] = [];
  let start = 0;

  while (start < patch.length) {
    const found = patch.indexOf(nextSection, start);
    const end = found === -1 ? patch.length : found + 1;

    sections.push(patch.subarray(start, end));
    start = end;
  }

  return sections;
};

/** Cuts the diff of a file into what is above its hunks and each of those. */
export const splitHunks = (part: Buffer): { readonly head: string; readonly hunks: Buffer[] } => {
  const hunks: Buffer[] = [];
  const first = part.indexOf(nextHunk);
  const headEnd = first === -1 ? part.length : first + 1;
  let start = headEnd;

  while (start < part.length) {
    const found = part.indexOf(nextHunk, start);
    const end = found === -1 ? part.length : found + 1;

    hunks.push(part.subarray(start, end));
    start = end;
  }

  return { head: part.toString('latin1', 0, headEnd), hunks };
};

const places = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@([^\n]*)\n/u;

export const readHunk = (hunk: Buffer): HunkPlaces => {
  const found = places.exec(hunk.toString('latin1', 0, hunk.indexOf('\n') + 1));

  if (!found) {
    throw new Error('A hunk starts without its places');
  }

  const [header, old, removed = '1', next, added = '1', heading = ''] = found;

  // An empty Git range names the line before the insertion point.
  return {
    old: Number(old) + Number(removed === '0'),
    next: Number(next) + Number(added === '0'),
    removed: Number(removed),
    added: Number(added),
    heading,
    body: hunk.subarray(header.length),
  };
};

/** The value of a line of the header, such as the mode of a new file. */
const valueOf = (head: string, name: string) =>
  head
    .split('\n')
    .find((line) => line.startsWith(name + ' '))
    ?.slice(name.length + 1);

/** A name that Git wrote, in quotes when it has unusual characters, without `a/` or `b/`. */
const withoutSide = (name: string) =>
  name.startsWith('"') ? '"' + name.slice('"a/'.length) : name.slice('a/'.length);

const withSide = (side: 'a' | 'b', name: string) =>
  name.startsWith('"') ? '"' + side + '/' + name.slice(1) : side + '/' + name;

const namesIn = (head: string) => {
  const line = head.slice(section.length, head.indexOf('\n'));
  // Without a rename, both names are the same but for the letter before them.
  const same = withoutSide(line.slice(0, (line.length - 1) / 2));

  return {
    from: valueOf(head, 'rename from') ?? same,
    path: valueOf(head, 'rename to') ?? valueOf(head, 'copy to') ?? same,
  };
};

const regular = '100644';

/**
 * Writes a file whose lines Git left out as one with a few bytes that differ when its content does.
 * Git takes it for a binary file, because it has an empty byte.
 */
const standIn = (head: string, path: string) => {
  const [ids = '', idsMode] = (valueOf(head, 'index') ?? '').split(' ');
  const mode = valueOf(head, 'new file mode') ?? valueOf(head, 'new mode') ?? idsMode ?? regular;
  const content = 'binary\0' + ids.slice(ids.indexOf('..'));
  const names = withSide('a', path) + ' ' + withSide('b', path);

  return Buffer.from(
    `${section}${names}\nnew file mode ${mode}\n@@ -0,0 +1 @@\n+${content}\n\\ No newline at end of file\n`,
    'latin1',
  );
};

/** Git gets an untracked file named - in this way, and refuses to apply a patch with that name. */
const dash = 'diff --git a/./- b/./-\n';

const nameDash = (part: Buffer) => {
  if (!part.toString('latin1', 0, dash.length).startsWith(dash)) {
    return part;
  }

  const { head, hunks } = splitHunks(part);

  return Buffer.concat([Buffer.from(head.replaceAll('/./-', '/-'), 'latin1'), ...hunks]);
};

/** Also of a file that could not be read when it was loaded. */
const lacksLines = /^(?:Binary files .* differ|This file cannot be read\.)$/mu;

/** A folder that is a repository or a worktree. Git refuses a patch with a name that ends in a slash. */
const isCheckout = /^This folder is a separate Git checkout\.$/mu;

/** Whether the base has the file, so that it has to go before the stand-in comes. */
const isInBase = (head: string) =>
  valueOf(head, 'index') !== undefined &&
  valueOf(head, 'new file mode') === undefined &&
  valueOf(head, 'copy to') === undefined;

/**
 * Makes a patch that Git can apply without the content of binary files. Those have to leave the base
 * first, by the names that Git wrote.
 */
export const applicable = (
  patch: Buffer,
): {
  readonly removed: readonly string[];
  readonly parts: readonly Buffer[];
  readonly standIns: StandIns;
} => {
  const removed: string[] = [];
  const parts: Buffer[] = [];
  const standIns = new Map<string, string>();

  for (const part of splitPatch(patch).map(nameDash)) {
    const { head, hunks } = splitHunks(part);

    if (hunks.length === 0 && isCheckout.test(head)) {
      continue;
    }

    if (hunks.length > 0 || !lacksLines.test(head)) {
      parts.push(part);

      continue;
    }

    const { from, path } = namesIn(head);

    if (isInBase(head)) {
      removed.push(from);
    }

    if (valueOf(head, 'deleted file mode') === undefined) {
      const [ids = ''] = (valueOf(head, 'index') ?? '').split(' ');

      parts.push(standIn(head, path));
      standIns.set(path, ids.slice(ids.indexOf('..') + '..'.length));
    }
  }

  return { removed, parts, standIns };
};
