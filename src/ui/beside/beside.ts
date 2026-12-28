import { Schema } from 'effect';

import { noFile } from '../../core/review.ts';
import type { NamedPlace, ShownComment, ShownLinesComment } from '../../core/review.ts';
import { NamePlace, Spot } from '../DiffView/DiffView.ts';

type Comment = typeof ShownComment.Type;

/** Something that the area shows. */
const Place = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal('comments'),
    editing: Schema.optionalKey(Schema.String),
    /** The comment that the reader chose. */
    at: Schema.UndefinedOr(Schema.String),
  }),
  Schema.Struct({ kind: Schema.Literal('search') }),
  /** Where a name is defined and used. `by` tells which question that answers. */
  Schema.Struct({
    kind: Schema.Literal('names'),
    by: Schema.String,
    /** Whether it was asked where there is no name, so that there is nothing to show again later. */
    nameless: Schema.optionalKey(Schema.Boolean),
  }),
  Schema.Struct({ kind: Schema.Literal('file'), index: Schema.Int }),
  /** A file that the review leaves alone. */
  Schema.Struct({ kind: Schema.Literal('unchanged'), path: Schema.String }),
]);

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
  /** The last thing of each kind that it showed, also after that left `back`. */
  last: Schema.Array(Place),
  /** How many times the reader went to an end of the file that shows, which Back undoes first. */
  ends: Schema.Int,
  /** How much wider than the area the diff is, for each kind of thing. */
  shares: Schema.Struct({
    comments: Schema.Finite,
    search: Schema.Finite,
    names: Schema.Finite,
    file: Schema.Finite,
    unchanged: Schema.Finite,
  }),
  /** What its diff does, once each time `sequence` changes. */
  act: Schema.Literals([
    'open',
    'line',
    'step',
    'half',
    'leaveForEnd',
    'return',
    'turnWhole',
    'turnView',
    'locate',
    'copy',
    'copyPlace',
    'comment',
    'name',
  ]),
  target: Schema.Int,
  sequence: Schema.Int,
  /** The name that the reader went to in the file that shows. */
  named: Schema.UndefinedOr(NamePlace),
  /** The lines that the reader went to there. */
  lines: Schema.UndefinedOr(Spot),
  /** Whether the comments were just copied. */
  copied: Schema.Boolean,
});

export type Beside = typeof Beside.Type;

const equalShare = 1;
const wideShare = 2;
/** A list needs less room than code. */
const listShare = 3;

export const closedBeside: Beside = {
  open: false,
  place: { kind: 'comments', at: undefined },
  back: [],
  last: [],
  ends: 0,
  shares: {
    comments: listShare,
    search: wideShare,
    names: wideShare,
    file: equalShare,
    unchanged: equalShare,
  },
  act: 'open',
  target: 0,
  sequence: 0,
  named: undefined,
  lines: undefined,
  copied: false,
};

const mostKept = 50;

/**
 * The comments on the whole review, and then the others in the order of the files. Those on a whole
 * file are before those on its lines. Those whose file has left the review come last.
 */
export const listComments = (
  comments: readonly Comment[],
  order: readonly number[],
): readonly Comment[] => {
  const places = new Map(order.map((index, place) => [index, place]));
  const last = order.length;

  const placeOf = (comment: Comment) => {
    if (comment.kind === 'review') {
      return -1;
    }

    return places.get(comment.index) ?? (comment.index === noFile ? last + 1 : last);
  };

  const pathOf = (comment: Comment) => (comment.kind === 'review' ? '' : (comment.path ?? ''));

  const lineOf = (comment: Comment) =>
    comment.kind === 'lines' ? (comment.lines[comment.under][0]?.[0] ?? 0) : 0;

  return comments.toSorted(
    (a, b) =>
      placeOf(a) - placeOf(b) || pathOf(a).localeCompare(pathOf(b)) || lineOf(a) - lineOf(b),
  );
};

/** The chosen comment, which is the first one until the reader chooses. */
export const chosenComment = (
  { place }: Pick<Beside, 'place'>,
  listed: readonly Comment[],
): Comment | undefined =>
  place.kind === 'comments' ? (listed.find(({ id }) => id === place.at) ?? listed[0]) : undefined;

/** The first comment in a file from the current one on, or else the first one. */
export const commentFrom = (
  listed: readonly Comment[],
  order: readonly number[],
  current: number,
): Comment | undefined => {
  const places = new Map(order.map((index, place) => [index, place]));
  const here = places.get(current) ?? 0;

  const isFrom = (comment: Comment) =>
    comment.kind !== 'review' && (places.get(comment.index) ?? -1) >= here;

  return listed.find(isFrom) ?? listed[0];
};

const linesAbove = 20;

/** Where a comment is about, close enough to its end that the comment itself is in view too. */
export const spotOf = ({ lines, under }: typeof ShownLinesComment.Type): typeof Spot.Type => {
  const first = lines[under][0]?.[0] ?? 1;
  const last = lines[under].at(-1)?.[1] ?? first;

  return {
    side: under === 'old' ? 'left' : 'right',
    line: Math.max(first, last - linesAbove),
  };
};

const isSamePlace = (a: Place, b: Place) => {
  if (a.kind === 'unchanged' && b.kind === 'unchanged') {
    return a.path === b.path;
  }

  if (a.kind === 'names' && b.kind === 'names') {
    return a.by === b.by;
  }

  return a.kind === 'file' && b.kind === 'file' ? a.index === b.index : a.kind === b.kind;
};

/** What the reader can choose to show. */
export const BesideKind = Schema.Literals(['comments', 'search', 'names', 'file']);

export type BesideKind = typeof BesideKind.Type;

/** To the reader, a file is a file, whether the change is in it or not. */
const kindOf = ({ kind }: Place): BesideKind => (kind === 'unchanged' ? 'file' : kind);

/** The last thing of a kind that the area showed. */
export const lastOf = ({ last }: Pick<Beside, 'last'>, kind: BesideKind): Place | undefined =>
  last.find((place) => kindOf(place) === kind);

/** Goes to the place that shows now, for a diff that opens again or shows something else. */
const settleBeside = (beside: Beside): Beside => {
  const { place, sequence } = beside;
  const target = place.kind === 'file' ? place.index : 0;
  const others = beside.last.filter((one) => kindOf(one) !== kindOf(place));
  const isNameless = place.kind === 'names' && place.nameless === true;

  return {
    ...beside,
    act: 'open',
    target,
    named: undefined,
    lines: undefined,
    ends: 0,
    last: isNameless ? beside.last : [...others, place],
    sequence: sequence + 1,
  };
};

const isPlace = (step: Beside['back'][number]): step is Place => step.kind !== 'diff';

/**
 * Lets a closed area start afresh, because Back must not show what was not on screen before. The
 * steps of the diff can still be undone, but the reader may have moved it since, so none of them
 * counts as the last move of what opens next.
 */
export const startAfresh = (beside: Beside): Beside => {
  if (beside.open) {
    return beside;
  }

  const back = beside.back.flatMap((step) => (isPlace(step) ? [] : [{ ...step, by: '' }]));

  return { ...beside, back };
};

/** Shows something, and keeps what was on screen there behind Back. */
export const showBeside = (beside: Beside, place: Place): Beside => {
  if (isSamePlace(beside.place, place)) {
    return beside.open ? beside : settleBeside({ ...beside, open: true });
  }

  const { back } = startAfresh(beside);
  const kept = beside.open ? [...back, beside.place].slice(-mostKept) : back;

  return settleBeside({ ...beside, open: true, place, back: kept });
};

/** Shows a name in a file that the review leaves alone. */
export const showLine = (
  beside: Beside,
  { path, line, start, end }: typeof NamedPlace.Type,
): Beside => ({
  ...showBeside(beside, { kind: 'unchanged', path }),
  act: 'line',
  named: { index: 0, side: 'right', line, start, end },
});

/** Shows lines of a file that the review leaves alone. */
export const showLines = (beside: Beside, path: string, lines: typeof Spot.Type): Beside => ({
  ...showBeside(beside, { kind: 'unchanged', path }),
  act: 'line',
  // The keys that scroll there leave another target behind.
  target: 0,
  named: undefined,
  lines,
  sequence: beside.sequence + 1,
});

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

/** Goes back to what the area showed last, unless a step in the diff came after it. */
export const goBack = (beside: Beside): Beside => {
  const last = beside.back.at(-1);

  return last && isPlace(last)
    ? settleBeside({ ...beside, place: last, back: beside.back.slice(0, -1) })
    : beside;
};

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

/**
 * The step in the diff that the reader can undo now. In an open area, what opened since comes first.
 */
export const stepBehind = ({
  open,
  back,
}: Pick<Beside, 'open' | 'back'>): typeof Left.Type | undefined => {
  const last = open ? back.at(-1) : back.findLast((step) => !isPlace(step));

  return last?.kind === 'diff' ? last : undefined;
};

/** Forgets the step in the diff that was undone. The area stays as it is. */
export const undoStep = (beside: Beside): Beside => {
  const step = stepBehind(beside);

  return step
    ? { ...beside, back: beside.back.toSpliced(beside.back.lastIndexOf(step), 1) }
    : beside;
};

/** The last list that the area showed, which it can show now or have behind something else. */
export const lastList = ({ place, back }: Pick<Beside, 'place' | 'back'>): Place | undefined =>
  [...back.filter(isPlace), place].findLast(
    ({ kind }) => kind === 'search' || kind === 'names' || kind === 'comments',
  );

/**
 * Shows a list again that is behind something else. A file that did not change goes, because the
 * reader came there from the list. The steps in the diff still count as one.
 */
export const bringBack = (beside: Beside, list: Place): Beside => {
  if (isSamePlace(beside.place, list)) {
    return beside.open ? beside : settleBeside({ ...beside, open: true });
  }

  const others = beside.back.toSpliced(beside.back.lastIndexOf(list), 1);
  const back = beside.place.kind === 'unchanged' ? others : [...others, beside.place];

  return settleBeside({ ...beside, open: true, place: list, back });
};

/** Goes to a line of a file that did not change, and keeps the steps in the diff as one. */
export const stepToLine = (beside: Beside, line: typeof NamedPlace.Type): Beside => ({
  ...showLine(beside, line),
  back: [...beside.back, beside.place].slice(-mostKept),
});

export const shareOf = ({ place, shares }: Pick<Beside, 'place' | 'shares'>): number =>
  shares[place.kind];

export const setShare = (beside: Beside, share: number): Beside => ({
  ...beside,
  shares: { ...beside.shares, [beside.place.kind]: share },
});

/** Goes between the two widths that suit what shows. */
export const turnShare = (beside: Beside): Beside => {
  const wide = beside.place.kind === 'comments' ? listShare : wideShare;

  const next = shareOf(beside) === wide ? equalShare : wide;

  return setShare(beside, next);
};

export const chooseComment = (beside: Beside, id: string): Beside =>
  beside.place.kind === 'comments' && beside.place.at !== id
    ? { ...beside, place: { ...beside.place, at: id } }
    : beside;

export const actBeside = (beside: Beside, act: Beside['act'], target: number): Beside => ({
  ...beside,
  act,
  target,
  sequence: beside.sequence + 1,
});

/** Goes to the end of the file that shows (1) or its start (-1). */
export const leaveForEndBeside = (beside: Beside, direction: 1 | -1): Beside => ({
  ...actBeside(beside, 'leaveForEnd', direction),
  ends: beside.ends + 1,
});

export const returnFromEnd = (beside: Beside): Beside => ({
  ...actBeside(beside, 'return', 0),
  ends: beside.ends - 1,
});

/**
 * Moves the files to their numbers in a newer version, without those that are gone. A file that was
 * left alone can have changed since.
 */
export const moveBeside = (
  beside: Beside,
  now: (index: number) => number | undefined,
  paths: readonly string[],
): Beside => {
  const move = (place: Place): readonly Place[] => {
    // Its lines are those of the version that it was asked in.
    if (place.kind === 'names') {
      return [];
    }

    if (place.kind === 'unchanged') {
      const changed = paths.indexOf(place.path);

      return changed === -1 ? [place] : [{ kind: 'file', index: changed }];
    }

    if (place.kind !== 'file') {
      return [place];
    }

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
    last: beside.last.flatMap(move),
    ends: 0,
    open: beside.open && !isGone,
  };
};
