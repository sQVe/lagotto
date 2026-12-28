import type { ChangeContent, FileDiffMetadata } from '@pierre/diffs';

export interface Width {
  readonly columns: number;
  readonly heights: (lines: readonly string[], columns: number) => readonly number[];
}

const gutterDigits = 4;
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

const partners = (short: string[], long: string[], offset: number) => {
  const others = long.map(wordsOf);
  const scores = short.map(wordsOf).map((words) => others.map((other) => similarity(words, other)));

  return scores.map((row, index) => {
    const current = index + offset;
    const match = best(row);

    if (match === undefined || match === current) {
      return current;
    }

    const score = row[match] ?? 0;
    const contested = scores.some((other) => other !== row && (other[match] ?? 0) >= score);

    return contested ? current : match;
  });
};

// The longer side fills every row. Only the excess height of its partner adds to the total.
const growsTaller = (
  short: string[],
  long: string[],
  rows: number[],
  offset: number,
  width: Width,
) => {
  if (width.columns === Infinity) {
    return false;
  }

  if (width.columns <= 0) {
    return true;
  }

  const heights = width.heights([...long, ...short], width.columns);

  if (heights.includes(0)) {
    return true;
  }

  const excess = (index: number, row: number) =>
    Math.max(0, (heights[long.length + index] ?? 0) - (heights[row] ?? 0));

  let change = 0;

  for (const [index, row] of rows.entries()) {
    change += excess(index, row) - excess(index, index + offset);
  }

  return change > 0;
};

const align = (diff: FileDiffMetadata, parts: ChangeContent[], width: Width) => {
  const [first] = parts;

  if (!first) {
    return parts;
  }

  const removed = parts.reduce((sum, part) => sum + part.deletions, 0);
  const added = parts.reduce((sum, part) => sum + part.additions, 0);

  if (removed === added || Math.min(removed, added) === 0) {
    return parts;
  }

  let { deletionLineIndex, additionLineIndex } = first;
  const old = diff.deletionLines.slice(deletionLineIndex, deletionLineIndex + removed);
  const next = diff.additionLines.slice(additionLineIndex, additionLineIndex + added);
  const grows = added > removed;
  // Pierre may already have put spare lines above the pairs.
  const offset = parts.length > 1 ? first.additions + first.deletions : 0;
  const [short, long] = grows ? [old, next] : [next, old];
  const rows = partners(short, long, offset);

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

  return growsTaller(short, long, rows, offset, width) ? parts : result;
};

const extraDigits = (start: number, count: number) =>
  Math.max(0, String(start + count - 1).length - gutterDigits);

export const pairLines = (diff: FileDiffMetadata, available: Width): void => {
  for (const hunk of diff.hunks) {
    const left = extraDigits(hunk.deletionStart, hunk.deletionCount);
    const right = extraDigits(hunk.additionStart, hunk.additionCount);
    // Both code columns share the space left after the two line numbers.
    const extra = (left + right) / 2;
    const width = { heights: available.heights, columns: available.columns - extra };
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
