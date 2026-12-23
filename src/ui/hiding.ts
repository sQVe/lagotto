import { Schema } from 'effect';

import type { Choices } from '../core/choices.ts';
import { patternJudge, patternsIn } from '../core/pathPatterns.ts';
import type { Verdict } from '../core/pathPatterns.ts';
import type { Review } from '../core/review.ts';
import { plural } from '../kit/plural.ts';

export interface Hiding {
  readonly review: Pick<typeof Review.Type, 'lagottoFile'> & {
    readonly files: readonly { readonly path: string }[];
  };
  readonly choices: Pick<typeof Choices.Type, 'hide' | 'hideEverywhere'>;
  /** The places that Show all passes over until the next reload. */
  readonly passed: readonly Outside[];
}

interface Judged {
  readonly written: string;
  /** For each file, what the patterns say about it. */
  readonly verdicts: readonly (Verdict | undefined)[];
}

/** The places outside the filter that hide files: lagotto.json, and the choice for all repositories. */
export const Outside = Schema.Literals(['lagottoFile', 'everywhere']);

type Outside = typeof Outside.Type;

/** How many files each place hides. */
export const HiddenBy = Schema.Struct({ lagottoFile: Schema.Int, everywhere: Schema.Int });

const judged = new WeakMap<Hiding['review']['files'], Map<Outside | 'here', Judged>>();

/**
 * Asks the patterns of one place about each file. Every key of a search asks again, and many patterns
 * take long, so the last answer of each place is kept.
 */
const judgeFiles = (
  files: Hiding['review']['files'],
  place: Outside | 'here',
  patterns: readonly string[],
) => {
  const places = judged.get(files) ?? new Map<Outside | 'here', Judged>();
  const written = JSON.stringify(patterns);
  const last = places.get(place);

  if (last?.written === written) {
    return last.verdicts;
  }

  const judge = patternJudge(patterns);
  const verdicts = files.map(({ path }) => judge(path));

  judged.set(files, places.set(place, { written, verdicts }));

  return verdicts;
};

/**
 * Finds the files to hide by pattern, and the place that hides each. The last place that says
 * anything about a file decides, so the reader has the last word.
 */
export const hiddenFiles = ({
  review,
  choices,
  passed,
}: Hiding): ReadonlyMap<number, Outside | 'here'> => {
  const { lagottoFile, files } = review;

  const outside = [
    { place: 'everywhere' as const, patterns: patternsIn(choices.hideEverywhere) },
    { place: 'lagottoFile' as const, patterns: lagottoFile?.hide ?? [] },
  ].filter(({ place }) => !passed.includes(place));

  const places = [{ place: 'here' as const, patterns: patternsIn(choices.hide) }, ...outside].map(
    ({ place, patterns }) => ({ place, verdicts: judgeFiles(files, place, patterns) }),
  );

  const found = files.flatMap((_, index) => {
    const last = places.find(({ verdicts }) => verdicts[index] !== undefined);

    return last?.verdicts[index] === 'hidden' ? [[index, last.place] as const] : [];
  });

  return new Map(found);
};

/** Counts what each place outside the filter hides, among the files that are hidden. */
export const countHidden = (
  places: ReadonlyMap<number, Outside | 'here'>,
  hidden: readonly number[],
): typeof HiddenBy.Type => {
  const count = (place: Outside) => hidden.filter((index) => places.get(index) === place).length;

  return { lagottoFile: count('lagottoFile'), everywhere: count('everywhere') };
};

/** Says how many files each place outside the filter hides, if any. */
export const describeOutside = ({
  lagottoFile,
  everywhere,
}: typeof HiddenBy.Type): string | undefined => {
  const byFile = lagottoFile > 0 ? [`${lagottoFile} by lagotto.json`] : [];
  const byChoice = everywhere > 0 ? [`${everywhere} in all repositories`] : [];
  const parts = [...byFile, ...byChoice];

  return parts.length === 0 ? undefined : parts.join(', ');
};

/** Says how many files are hidden, and how many of them by a place outside the filter. */
export const describeHidden = (
  hidden: number,
  total: number,
  hiddenBy: typeof HiddenBy.Type,
): string => {
  const outside = describeOutside(hiddenBy);
  const words = `${hidden} of ${plural(total, 'file')} hidden`;

  return outside === undefined ? words : words + ', ' + outside;
};
