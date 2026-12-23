import { Effect, Option, Schema } from 'effect';

import { trimPatterns } from './pathPatterns.ts';
import { plainText } from './plainText.ts';
import type { LagottoFile, ReviewError } from './review.ts';

type Content = Omit<typeof LagottoFile.Type, 'problem'> & {
  /** What is wrong with the file, to be read after its name. */
  readonly fault?: string;
};

/** Runs Git in the root of the repository. */
type RunGit<R> = (
  args: string[],
) => Effect.Effect<
  { readonly code: number; readonly output: string; readonly valid: boolean },
  ReviewError,
  R
>;

const name = 'lagotto.json';

const sizeLimit = 65_536;
const patternLimit = 100;
const lengthLimit = 100;

/**
 * Every letter of a pattern may be compared with every letter of a path. The slowest patterns take up
 * to about three seconds.
 */
const workLimit = 200_000_000;

/** What a pattern or a path costs before its first letter, counted in letters. */
const startCost = 10;

const Fields = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown));
const decodeFields = Schema.decodeUnknownOption(Fields);
const decodePatterns = Schema.decodeUnknownOption(Schema.Array(Schema.String));

const countCost = (texts: readonly string[]) =>
  texts.reduce((total, text) => total + startCost + text.length, 0);

const hidesNothing = (fault: string): Content => ({
  hide: [],
  fault: fault + ' It hides nothing.',
});

const readHide = (value: unknown, paths: readonly string[]): Content => {
  const patterns = Option.getOrUndefined(decodePatterns(value));

  if (!patterns) {
    return hidesNothing('needs a list of texts in “hide”.');
  }

  if (patterns.length > patternLimit) {
    return hidesNothing(`has more than ${patternLimit} patterns.`);
  }

  if (patterns.some((pattern) => pattern.length > lengthLimit)) {
    return hidesNothing(`has a pattern of more than ${lengthLimit} letters.`);
  }

  if (countCost(patterns) * countCost(paths) > workLimit) {
    return hidesNothing('has too many patterns for a review this large.');
  }

  return { hide: trimPatterns(patterns) };
};

const namesShown = 3;
const nameLength = 40;

const describeUnknown = (names: readonly string[]) => {
  const shown = names
    .slice(0, namesShown)
    .map((unknown) => '“' + plainText(unknown, nameLength) + '”')
    .join(', ');

  const more = names.length > namesShown ? ' and more' : '';

  return 'has names that Lagotto does not know: ' + shown + more + '. The rest still counts.';
};

/** Reads what somebody wrote by hand, and may have written to do harm. */
export const parseLagottoFile = (text: string, paths: readonly string[]): Content => {
  const fields = Option.getOrUndefined(decodeFields(text));

  if (!fields) {
    return hidesNothing('is not a JSON object.');
  }

  const { hide = [], ...others } = fields;
  const read = readHide(hide, paths);
  const unknown = Object.keys(others);

  if (unknown.length === 0) {
    return read;
  }

  const faults = [describeUnknown(unknown), ...(read.fault === undefined ? [] : [read.fault])];

  return { ...read, fault: faults.join(' It also ') };
};

const unreadable = hidesNothing('cannot be read.');

const readContent = Effect.fn('readContent')(function* <R>(
  run: RunGit<R>,
  ref: string,
  paths: readonly string[],
) {
  const listed = yield* run(['ls-tree', '--full-tree', '-l', '-z', ref, '--', name]);

  if (listed.code !== 0) {
    return unreadable;
  }

  if (listed.output === '') {
    return undefined;
  }

  const [mode = '', type, object = '', size] = listed.output.split(/[\t ]+/u);

  // Git keeps a link as a file that holds the path it points to.
  if (type !== 'blob' || !mode.startsWith('100')) {
    return hidesNothing('is not a file.');
  }

  if (Number(size) > sizeLimit) {
    return hidesNothing('is larger than 64 KB.');
  }

  const blob = yield* run(['cat-file', 'blob', object]);

  return blob.code === 0 && blob.valid ? parseLagottoFile(blob.output, paths) : unreadable;
});

/**
 * Reads lagotto.json as it is in the base, so that a branch cannot hide its own files. Whatever is
 * wrong with it, the review goes on.
 */
export const readLagottoFile = <R>(
  run: RunGit<R>,
  { ref, base, paths }: { ref: string; base: string; paths: readonly string[] },
): Effect.Effect<typeof LagottoFile.Type | undefined, never, R> =>
  readContent(run, ref, paths).pipe(
    // Git may have to get the file from a server first.
    Effect.timeout('5 seconds'),
    Effect.orElseSucceed(() => unreadable),
    Effect.map((content) => {
      if (!content) {
        return undefined;
      }

      const { hide, fault } = content;

      return fault === undefined ? { hide } : { hide, problem: `${name} on ${base} ${fault}` };
    }),
  );
