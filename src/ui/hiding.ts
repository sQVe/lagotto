import { Schema } from 'effect';

import type { Choices } from '../core/choices.ts';
import { patternFinder, patternsIn } from '../core/pathPatterns.ts';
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

/** The places outside the filter that hide files: lagotto.json, and the choice for all repositories. */
export const Outside = Schema.Literals(['lagottoFile', 'everywhere']);

type Outside = typeof Outside.Type;

/** How many files each place hides. */
export const HiddenBy = Schema.Struct({ lagottoFile: Schema.Int, everywhere: Schema.Int });

const findHidden = ({ review, choices, passed }: Hiding): ReadonlyMap<number, Outside | 'here'> => {
  const { lagottoFile, files } = review;

  const outside = [
    { place: 'lagottoFile' as const, patterns: lagottoFile?.hide ?? [] },
    { place: 'everywhere' as const, patterns: patternsIn(choices.hideEverywhere) },
  ].filter(({ place }) => !passed.includes(place));

  const all = [...outside, { place: 'here' as const, patterns: patternsIn(choices.hide) }].flatMap(
    ({ place, patterns }) => patterns.map((pattern) => ({ place, pattern })),
  );

  const find = patternFinder(all.map(({ pattern }) => pattern));

  const found = files.flatMap(({ path }, index) => {
    const place = all[find(path) ?? -1]?.place;

    return place === undefined ? [] : [[index, place] as const];
  });

  return new Map(found);
};

type Places = ReturnType<typeof findHidden>;

const lastFound = new WeakMap<Hiding['review']['files'], { decides: string; places: Places }>();

/**
 * Finds the files to hide by pattern, and the place each pattern is from. The reader has the last
 * word. Every key of a search asks again, and many patterns take long, so the last answer is kept.
 */
export const hiddenFiles = (hiding: Hiding): Places => {
  const { review, choices, passed } = hiding;
  const { files, lagottoFile } = review;
  const decides = JSON.stringify([lagottoFile?.hide, choices.hideEverywhere, choices.hide, passed]);
  const last = lastFound.get(files);

  if (last?.decides === decides) {
    return last.places;
  }

  const places = findHidden(hiding);

  lastFound.set(files, { decides, places });

  return places;
};

/** Counts what each place outside the filter hides, among the files that are hidden. */
export const countHidden = (places: Places, hidden: readonly number[]): typeof HiddenBy.Type => {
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
