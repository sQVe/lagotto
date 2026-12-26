import { DefaultLinesDiffComputer } from 'vscode-diff';

/** Text that changed within one line, counted among the lines of its version. */
export interface ChangedPart {
  readonly line: number;
  readonly start: number;
  readonly end: number;
}

export interface ChangedWords {
  readonly left: readonly ChangedPart[];
  readonly right: readonly ChangedPart[];
}

/** Lines and columns count from one. */
interface Stretch {
  readonly startLineNumber: number;
  readonly startColumn: number;
  readonly endLineNumber: number;
  readonly endColumn: number;
}

const options = { ignoreTrimWhitespace: false, maxComputationTimeMs: 1000, computeMoves: false };

const computer = new DefaultLinesDiffComputer();

// The time limit above does not hold within one line, where the time grows with its square.
const longest = 5000;

/** Longer lines count as empty, so they get no marks and do not delay the others. */
const comparable = (lines: readonly string[]): string[] =>
  // The package fails on a text without lines.
  lines.length === 0 ? [''] : lines.map((line) => (line.length > longest ? '' : line));

const partsOf = (
  lines: readonly string[],
  { startLineNumber, startColumn, endLineNumber, endColumn }: Stretch,
): ChangedPart[] =>
  lines.slice(startLineNumber - 1, endLineNumber).flatMap((text, index) => {
    const line = startLineNumber - 1 + index;
    const start = index === 0 ? startColumn - 1 : 0;
    const end = line === endLineNumber - 1 ? endColumn - 1 : text.length;

    return start < end ? [{ line, start, end }] : [];
  });

/** Compares two versions of some lines as one text, so a match can be on another line. */
export const changedWords = (old: readonly string[], next: readonly string[]): ChangedWords => {
  const [before, after] = [comparable(old), comparable(next)];
  const { changes } = computer.computeDiff(before, after, options);
  const stretches = changes.flatMap(({ innerChanges }) => innerChanges ?? []);

  return {
    left: stretches.flatMap(({ originalRange }) => partsOf(before, originalRange)),
    right: stretches.flatMap(({ modifiedRange }) => partsOf(after, modifiedRange)),
  };
};
