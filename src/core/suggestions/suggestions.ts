import { isAbsolute, relative } from 'node:path';

import { Effect, Option, Schema } from 'effect';
import type { FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import type { ChangedLines } from '../changedLines.ts';
import { ReviewError } from '../review.ts';
import type { ReviewFile, Suggestion } from '../review.ts';
import { isQuoted, lineWith, namesOthers, reasonText } from './check.ts';
import { askClaude } from './claude.ts';
import { answerSchema, Claim, questionAbout } from './question.ts';
import type { AskedFile } from './question.ts';

type Reading<A> = Effect.Effect<A, ReviewError, Services>;
type Services = FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner;

/** What the reader sees. Answers are checked against it, also when the working files are newer. */
interface OpenReview {
  readonly root: string;
  readonly files: readonly (typeof ReviewFile.Type)[];
  /** The diff of a file, or nothing when it is larger than the limit. */
  readonly readDiff: (index: number, limit: number) => Reading<string | undefined>;
  readonly readChanges: (index: number) => Reading<ChangedLines>;
  readonly readVersions: (
    index: number,
  ) => Reading<{ readonly old: readonly string[]; readonly new: readonly string[] }>;
  /** The lines of a file that the review leaves alone. */
  readonly readUnchanged: (path: string) => Reading<readonly string[]>;
  /** The paths of those files. */
  readonly listUnchanged: Reading<readonly string[]>;
}

type Suggested = typeof Suggestion.Type;

/** About 100,000 tokens, which leaves the agent room to read the repository. */
const diffLimit = 400_000;

/** The list of more files leaves the agent no room to read them. */
const mostAsked = 2000;

const isAskable = ({ group, additions, deletions }: OpenReview['files'][number]) =>
  group !== 'generated' && additions + deletions > 0;

const readAsked = Effect.fn('readAsked')(function* (
  { files, readDiff }: OpenReview,
  indices: readonly number[],
) {
  if (indices.length > mostAsked) {
    return yield* new ReviewError({ message: 'These are too many files. Ask about fewer.' });
  }

  const asked: AskedFile[] = [];
  let room = diffLimit;

  for (const index of indices) {
    const file = files[index];

    if (!file) {
      return yield* new ReviewError({ message: 'Unknown file.' });
    }

    if (isAskable(file)) {
      const { path, additions, deletions } = file;
      const diff = yield* readDiff(index, room);

      // The agent cannot read a deleted file instead.
      if (diff !== undefined || file.status !== 'D') {
        asked.push({ path, additions, deletions, diff });
      }

      room -= diff?.length ?? 0;
    }
  }

  return asked;
});

const readChangedLines = Effect.fn('readChangedLines')(function* (
  review: OpenReview,
  index: number,
) {
  const { places } = yield* review.readChanges(index);
  const versions = yield* review.readVersions(index);

  return places.map(
    (place) => (place < 0 ? versions.old[-place - 1] : versions.new[place - 1]) ?? '',
  );
});

const readNow = Effect.fn('readNow')(function* (review: OpenReview, path: string) {
  const index = review.files.findIndex((file) => file.path === path && file.status !== 'D');

  return index === -1 ? yield* review.readUnchanged(path) : (yield* review.readVersions(index)).new;
});

/** Finds the other place that a reason is about, or nothing when it is not there. */
const findPlace = Effect.fn('findPlace')(function* (
  review: OpenReview,
  { path: named, line, text }: NonNullable<Claim['elsewhere']>,
) {
  const path = isAbsolute(named) ? relative(review.root, named) : named;
  const lines = yield* readNow(review, path).pipe(Effect.orElseSucceed(() => []));
  const found = lineWith(lines, { text, line });

  return found === undefined ? undefined : { path, line: found, text: text.trim() };
});

/** Finds the file that a claim is about, or nothing when its quote is not in what it changes. */
const findChanged = Effect.fn('findChanged')(function* (
  review: OpenReview,
  indices: readonly number[],
  { path, quote }: Claim,
) {
  // A file that Git stopped tracking is listed twice, as deleted and as new.
  for (const index of indices.filter((one) => review.files[one]?.path === path)) {
    if (isQuoted(yield* readChangedLines(review, index), quote)) {
      return index;
    }
  }

  return undefined;
});

/** Turns what the agent says about a file into a suggestion, if everything in it holds. */
const checkClaim = Effect.fn('checkClaim')(function* (
  review: OpenReview,
  { indices, all }: { indices: readonly number[]; all: readonly string[] },
  claim: Claim,
) {
  const { path, quote, elsewhere } = claim;
  const reason = reasonText(claim.reason.replaceAll(review.root + '/', ''));
  const index = yield* findChanged(review, indices, claim);
  const place = elsewhere && (yield* findPlace(review, elsewhere));
  const isMissing = elsewhere !== undefined && place === undefined;

  if (index === undefined || isMissing || reason === '') {
    return undefined;
  }

  const quoted = [path, review.files[index]?.from ?? path, place?.path ?? path];

  if (namesOthers(reason, { quoted, all })) {
    return undefined;
  }

  const suggestion: Suggested = {
    index,
    reason,
    quote: quote.trim(),
    ...(place ? { elsewhere: place } : {}),
  };

  return suggestion;
});

const readAnswer = Schema.decodeUnknownOption(
  Schema.Struct({ files: Schema.Array(Schema.Unknown) }),
);

const readClaim = Schema.decodeUnknownOption(Claim);

/**
 * Asks the reader's coding agent which of these files to read closely, in what order and why. Leaves
 * out each file about which it says something that is not in the code.
 */
export const suggestFiles: (
  review: OpenReview,
  indices: readonly number[],
) => Effect.Effect<readonly Suggested[], ReviewError, Services> = Effect.fn('suggestFiles')(
  function* (review: OpenReview, indices: readonly number[]) {
    const asked = yield* readAsked(review, indices);

    if (asked.length === 0) {
      return [];
    }

    const said = yield* askClaude(review.root, questionAbout(review.root, asked), answerSchema());
    const answer = readAnswer(said);

    if (Option.isNone(answer)) {
      return yield* new ReviewError({
        message: 'Claude Code gave an answer that Lagotto cannot read. Try again.',
      });
    }

    const unchanged = yield* review.listUnchanged;
    const changed = review.files.flatMap(({ path, from }) => [path, from ?? path]);
    const all = [...changed, ...unchanged];
    const suggestions = new Map<number, Suggested>();

    for (const item of answer.value.files) {
      const claim = Option.getOrUndefined(readClaim(item));
      const checked = claim && (yield* checkClaim(review, { indices, all }, claim));

      if (checked && !suggestions.has(checked.index)) {
        suggestions.set(checked.index, checked);
      }
    }

    return Array.from(suggestions.values());
  },
);
