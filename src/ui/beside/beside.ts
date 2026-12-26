import { Schema } from 'effect';

import { noFile } from '../../core/review.ts';

/** Something that the area shows. */
const Place = Schema.Struct({ kind: Schema.Literal('file'), index: Schema.Int });

type Place = typeof Place.Type;

/** Where the reader was in the diff before something in the area moved it. */
const Left = Schema.Struct({
  kind: Schema.Literal('diff'),
  index: Schema.Int,
  /** What moved it, so that going there again keeps the first place. */
  by: Schema.String,
});

/** The area beside the diff. It keeps what it shows while it is hidden. */
export const Beside = Schema.Struct({
  open: Schema.Boolean,
  place: Place,
  /** What it showed before, the last one at the end. */
  back: Schema.Array(Schema.Union([Place, Left])),
  /** How much wider than the area the diff is, for each kind of thing. */
  shares: Schema.Struct({ file: Schema.Finite }),
  /** What its diff does, once each time `sequence` changes. */
  act: Schema.Literals(['open', 'step', 'turnWhole', 'turnView', 'locate', 'copy', 'comment']),
  target: Schema.Int,
  sequence: Schema.Int,
});

export type Beside = typeof Beside.Type;

const equalShare = 1;
const wideShare = 2;

export const closedBeside: Beside = {
  open: false,
  place: { kind: 'file', index: noFile },
  back: [],
  shares: { file: equalShare },
  act: 'open',
  target: 0,
  sequence: 0,
};

const mostKept = 50;

const isSamePlace = (a: Place, b: Place) => a.index === b.index;

/** Goes to the place that shows now, for a diff that opens again or shows something else. */
const settleBeside = (beside: Beside): Beside => {
  const { place, sequence } = beside;

  return { ...beside, act: 'open', target: place.index, sequence: sequence + 1 };
};

/** Shows something, and keeps what was there behind Back. */
export const showBeside = (beside: Beside, place: Place): Beside => {
  if (isSamePlace(beside.place, place)) {
    return beside.open ? beside : settleBeside({ ...beside, open: true });
  }

  const isEmpty = beside.place.index === noFile;
  const back = isEmpty ? [] : [...beside.back, beside.place].slice(-mostKept);

  return settleBeside({ ...beside, open: true, place, back });
};

/** Remembers where the reader is in the diff, before something here moves it. */
export const leaveDiff = (beside: Beside, index: number, by: string): Beside => ({
  ...beside,
  back: [...beside.back, { kind: 'diff' as const, index, by }].slice(-mostKept),
});

/** Whether this already moved the diff last, and Back still undoes that. */
export const hasLeft = ({ back }: Pick<Beside, 'back'>, by: string): boolean => {
  const last = back.at(-1);

  return last?.kind === 'diff' && last.by === by;
};

/** Goes one step back. A step in the diff leaves the area as it is. */
export const goBack = (beside: Beside): Beside => {
  const last = beside.back.at(-1);
  const back = beside.back.slice(0, -1);

  if (!last) {
    return beside;
  }

  if (last.kind === 'diff') {
    return { ...beside, back };
  }

  return settleBeside({ ...beside, place: last, back });
};

const isPlace = (step: Beside['back'][number]): step is Place => step.kind !== 'diff';

/** What the area showed before this, under any steps in the diff since. */
export const placeBehind = ({ back }: Pick<Beside, 'back'>): Place | undefined =>
  back.findLast(isPlace);

/** Shows what the area had before. The diff stays where it is, and its own steps can be undone. */
export const returnToPlace = (beside: Beside): Beside => {
  const place = placeBehind(beside);

  if (!place) {
    return beside;
  }

  const back = beside.back.toSpliced(beside.back.lastIndexOf(place), 1);

  return settleBeside({ ...beside, place, back });
};

/** Whether something in the area moved the diff last. */
export const hasMovedDiff = ({ back }: Pick<Beside, 'back'>): boolean =>
  back.at(-1)?.kind === 'diff';

export const shareOf = ({ place, shares }: Pick<Beside, 'place' | 'shares'>): number =>
  shares[place.kind];

export const setShare = (beside: Beside, share: number): Beside => ({
  ...beside,
  shares: { ...beside.shares, [beside.place.kind]: share },
});

/** Goes between the two widths that suit what shows. */
export const turnShare = (beside: Beside): Beside => {
  const next = shareOf(beside) === wideShare ? equalShare : wideShare;

  return setShare(beside, next);
};

export const actBeside = (beside: Beside, act: Beside['act'], target: number): Beside => ({
  ...beside,
  act,
  target,
  sequence: beside.sequence + 1,
});

/** Moves the files to their numbers in a newer version, without those that are gone. */
export const moveBeside = (beside: Beside, now: (index: number) => number | undefined): Beside => {
  const move = (place: Place): readonly Place[] => {
    const index = now(place.index);

    return index === undefined ? [] : [{ ...place, index }];
  };

  // Another version of the diff does not know where the reader was in this one.
  const places = beside.back.filter((step) => step.kind !== 'diff');
  const back = places.flatMap(move);
  const [place] = move(beside.place);
  const isGone = place === undefined;

  return {
    ...beside,
    place: place ?? closedBeside.place,
    back: isGone ? [] : back,
    open: beside.open && !isGone,
  };
};
