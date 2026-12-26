import { icons } from '../../kit/icons/icons.ts';
import { describeMany, moveNames } from '../queue.ts';
import { hotkeySynonyms, synonyms } from './synonyms.ts';

interface Files {
  /** The files that moving is about, when it is not the current one. */
  readonly moving: readonly number[];
  readonly waiting: readonly number[];
  readonly selected: number;
}

interface Moves {
  readonly review: { readonly label: string; readonly synonyms: string; readonly icon: string };
  readonly putOff: { readonly label: string; readonly canPutOff: boolean };
}

/** What moves the current file, or all that are selected. */
export const describeMoves = ({ moving, waiting, selected }: Files): Moves => {
  const isMany = moving.length > 0;
  const many = describeMany(moving, waiting);
  const isWaiting = isMany ? many.isEvery : waiting.includes(selected);
  const canPutOff = isMany ? many.canPutOff : isWaiting && waiting.at(-1) !== selected;

  const review = isWaiting
    ? { synonyms: synonyms.unreview, icon: icons.unreview }
    : { synonyms: hotkeySynonyms.review, icon: icons.review };

  return {
    review: { ...review, label: isMany ? many.review : moveNames.review(isWaiting) },
    putOff: { label: isMany && canPutOff ? many.putOff : moveNames.putOff, canPutOff },
  };
};
