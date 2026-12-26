export const longestLine = 300;

const mostLines = 20;
const linesAtEnds = 5;
/** The fewest marks that make a block. */
const fenceMarks = 3;
/** How much of a long line to show before the characters that a comment is about. */
const leadIn = 100;

/** Backticks that are more than any in the text. */
const marksFor = (text: string, fewest: number) => {
  const longest = Math.max(fewest - 1, ...Array.from(text.matchAll(/`+/gu), ([run]) => run.length));

  return '`'.repeat(longest + 1);
};

/**
 * Text as code within a line. Markdown takes a space from both ends, so one is added there. A line
 * break in the text would let the rest out of the code, so it is replaced.
 */
export const codeSpan = (text: string): string => {
  const line = text.replaceAll(/[\n\r]/gu, '\uFFFD');
  const marks = marksFor(line, 1);
  const room = /^`|`$|^ .* $/u.test(line) ? ' ' : '';

  return marks + room + line + room + marks;
};

const leftOut = (count: number, what: string) => '… (' + count + ' ' + what + ' left out)';

const shortenLine = (line: string, from = 0) => {
  if (line.length <= longestLine) {
    return line;
  }

  const start = Math.min(Math.max(0, from - leadIn), line.length - longestLine);
  const before = start > 0 ? '… ' : '';
  const shown = line.slice(start, start + longestLine);

  return before + shown + ' ' + leftOut(line.length - longestLine, 'characters');
};

const shorten = (lines: readonly string[]) =>
  lines.length <= mostLines
    ? lines
    : [
        ...lines.slice(0, linesAtEnds),
        leftOut(lines.length - 2 * linesAtEnds, 'lines'),
        ...lines.slice(-linesAtEnds),
      ];

/** A block of code, with the characters that matter in its first line when that is long. */
export const fence = (lines: readonly string[], language: string, from?: number): string => {
  const [first = '', ...others] = shorten(lines);
  const text = [shortenLine(first, from), ...others.map((line) => shortenLine(line))].join('\n');
  const marks = marksFor(text, fenceMarks);

  return [marks + language, text, marks].join('\n');
};

/** What names a language after a fence, which is the end of the file name for most of them. */
export const languageOf = (path: string): string =>
  /\.([a-z0-9]+)$/iu.exec(path)?.[1]?.toLowerCase() ?? '';
