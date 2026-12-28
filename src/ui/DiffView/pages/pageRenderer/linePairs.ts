import type { ChangeContent, FileDiffMetadata } from '@pierre/diffs';

interface Width {
  readonly columns: number;
  readonly tabWidth: number;
}

const minimumShared = 0.6;

const wordsOf = (line: string) => {
  const words = line.match(/[\p{L}\p{N}\p{M}_]+/gu) ?? [];
  const counts = new Map<string, number>();

  for (const word of words) {
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }

  return { counts, size: words.length };
};

type Words = ReturnType<typeof wordsOf>;

const similarity = (a: Words, b: Words) => {
  let shared = 0;

  for (const [word, count] of a.counts) {
    shared += Math.min(count, b.counts.get(word) ?? 0);
  }

  return shared === 0 ? 0 : (2 * shared) / (a.size + b.size);
};

const best = (scores: readonly number[]) => {
  const highest = Math.max(...scores);
  const index = scores.indexOf(highest);

  return highest >= minimumShared && scores.lastIndexOf(highest) === index ? index : undefined;
};

const mayWrap = (line: string, { columns, tabWidth }: Width) => {
  let width = 0;

  for (const letter of line.replace(/\r?\n$/u, '')) {
    if (letter === '\t') {
      width += tabWidth - (width % tabWidth);
    } else {
      width += letter > '~' ? 2 : 1;
    }
  }

  return width > columns;
};

// A row can grow if two long lines that wrapped together are pulled apart.
const partners = (short: string[], long: string[], offset: number, width: Width) => {
  const others = long.map(wordsOf);
  const scores = short.map(wordsOf).map((words) => others.map((other) => similarity(words, other)));

  return scores.map((row, index) => {
    const current = index + offset;
    const match = best(row);

    if (match === undefined || match === current) {
      return current;
    }

    const reverse = scores.map((line) => line[match] ?? 0);

    if (best(reverse) !== index) {
      return current;
    }

    if (mayWrap(short[index] ?? '', width) && mayWrap(long[current] ?? '', width)) {
      return current;
    }

    return match;
  });
};

const align = (diff: FileDiffMetadata, parts: ChangeContent[], width: Width) => {
  const [first] = parts;

  if (!first) {
    return parts;
  }

  const removed = parts.reduce((sum, part) => sum + part.deletions, 0);
  const added = parts.reduce((sum, part) => sum + part.additions, 0);

  if (removed === added || removed === 0 || added === 0) {
    return parts;
  }

  let { deletionLineIndex, additionLineIndex } = first;
  const old = diff.deletionLines.slice(deletionLineIndex, deletionLineIndex + removed);
  const next = diff.additionLines.slice(additionLineIndex, additionLineIndex + added);
  const grows = added > removed;
  // Pierre may already have put spare lines above the pairs.
  const offset = parts.length > 1 ? first.additions + first.deletions : 0;
  const rows = grows ? partners(old, next, offset, width) : partners(next, old, offset, width);

  if (rows.every((row, index) => row === index + offset)) {
    return parts;
  }

  const result: ChangeContent[] = [];

  const append = (pairs: number, extra: number) => {
    const deletions = grows ? pairs : pairs + extra;
    const additions = grows ? pairs + extra : pairs;

    result.push({ type: 'change', deletionLineIndex, additionLineIndex, deletions, additions });
    deletionLineIndex += deletions;
    additionLineIndex += additions;
  };

  let above = -1;
  let run = 0;

  for (const row of rows) {
    if (row <= above) {
      return parts;
    }

    if (row > above + 1) {
      if (run > 0) {
        append(run, 0);
      }

      append(0, row - above - 1);
      run = 0;
    }

    run++;
    above = row;
  }

  append(run, Math.max(added, removed) - above - 1);

  return result;
};

export const pairLines = (diff: FileDiffMetadata, width: Width): void => {
  for (const hunk of diff.hunks) {
    const content: typeof hunk.hunkContent = [];
    let parts: ChangeContent[] = [];

    for (const part of hunk.hunkContent) {
      if (part.type === 'change') {
        parts.push(part);
      } else {
        content.push(...align(diff, parts, width), part);
        parts = [];
      }
    }

    content.push(...align(diff, parts, width));
    hunk.hunkContent = content;
  }
};
