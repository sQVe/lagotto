import { Schema } from 'effect';

import type { Outside } from '../core/hiddenFiles.ts';
import { plural } from '../kit/plural.ts';

export const HiddenBy = Schema.Struct({ lagottoFile: Schema.Int, everywhere: Schema.Int });

export const countHidden = (
  places: ReadonlyMap<number, Outside | 'here'>,
  hidden: readonly number[],
): typeof HiddenBy.Type => {
  const count = (place: Outside) => hidden.filter((index) => places.get(index) === place).length;

  return { lagottoFile: count('lagottoFile'), everywhere: count('everywhere') };
};

export const describeOutside = ({
  lagottoFile,
  everywhere,
}: typeof HiddenBy.Type): string | undefined => {
  const byFile = lagottoFile > 0 ? [`${lagottoFile} by lagotto.json`] : [];
  const byChoice = everywhere > 0 ? [`${everywhere} in all repositories`] : [];
  const parts = [...byFile, ...byChoice];

  return parts.length === 0 ? undefined : parts.join(', ');
};

export const describeHidden = (
  hidden: number,
  total: number,
  hiddenBy: typeof HiddenBy.Type,
): string => {
  const outside = describeOutside(hiddenBy);
  const words = `${hidden} of ${plural(total, 'file')} hidden`;

  return outside === undefined ? words : words + ', ' + outside;
};
