import { Equal, Schema } from 'effect';

import { NameAt, NamePlaces } from '../../../core/review.ts';
import type { FoundLine, NamedPlace } from '../../../core/review.ts';
import type { NamePlace, NameSpot } from '../../DiffView/DiffView.ts';

interface Group {
  kind: 'definitions' | 'passedIn' | 'uses' | 'callers';
  group: FoundName['found']['uses'];
  from: number;
}

const asked = {
  /** Tells this question from others. */
  by: Schema.String,
  at: Schema.UndefinedOr(NameAt),
};

export const FoundName = Schema.Struct({
  ...asked,
  state: Schema.Literal('found'),
  found: NamePlaces,
  /** The place that the reader went to, counted through all groups. */
  row: Schema.UndefinedOr(Schema.Int),
  /** Whether it lists the places that are only possible uses. */
  listsUnknown: Schema.Boolean,
});

export type FoundName = typeof FoundName.Type;

/** Where a name is defined and used, once the host has found it. */
export const NameAnswer = Schema.Union([
  Schema.Struct({ ...asked, state: Schema.Literal('asked') }),
  /** There was no name that the rules know. */
  Schema.Struct({ ...asked, state: Schema.Literal('nothing') }),
  Schema.Struct({ ...asked, state: Schema.Literal('failed'), problem: Schema.String }),
  FoundName,
]);

export type NameAnswer = typeof NameAnswer.Type;

/** More places than this start behind their number. */
const mostListed = 20;

/** What to ask the host about a name in one of the files that a diff shows. */
export const nameIn = (
  files: readonly { readonly path: string; readonly status?: string }[],
  spot: typeof NameSpot.Type | undefined,
): typeof NameAt.Type | undefined => {
  const file = spot && files[spot.index];

  if (!spot || !file) {
    return undefined;
  }

  const { side, line, character, last } = spot;
  // The comparison shows a deleted file for its comments as if the new version had it.
  const isBefore = side === 'left' || file.status === 'D';

  return {
    path: file.path,
    side: isBefore ? 'before' : 'after',
    line,
    character,
    ...(last !== undefined && { last }),
  };
};

/** The first name in a match of a search. */
export const nameInMatch = (
  files: readonly { readonly path: string; readonly status?: string }[],
  found: typeof FoundLine.Type | undefined,
  nth: number,
): typeof NameAt.Type | undefined => {
  if (!found) {
    return undefined;
  }

  const { file: index, kind, line, starts, excerpt } = found;
  const side = kind === 'removed' ? 'left' : 'right';
  const lead = Math.max(0, excerpt[1].search(/[\p{ID_Continue}$]/u));

  return nameIn(files, { index, side, line, character: (starts[nth] ?? 0) + lead });
};

export const groupsOf = ({
  found,
  listsUnknown,
}: FoundName): { groups: Group[]; unknownAt: number; visible: number } => {
  const groups: Group[] = [];
  let from = 0;

  for (const kind of ['definitions', 'passedIn', 'uses', 'callers'] as const) {
    const group = found[kind];

    if (group) {
      groups.push({ kind, group, from });
      from += group.places.length;
    }
  }

  return {
    groups,
    unknownAt: from,
    visible: from + (listsUnknown ? found.unknown.places.length : 0),
  };
};

export const placesOf = (answer: FoundName): readonly (typeof NamedPlace.Type)[] => [
  ...groupsOf(answer).groups.flatMap(({ group }) => group.places),
  ...answer.found.unknown.places,
];

export const answerWith = (
  { by, at }: NameAnswer,
  found: typeof NamePlaces.Type | undefined,
): NameAnswer =>
  found
    ? {
        by,
        at,
        state: 'found',
        found,
        row: undefined,
        listsUnknown: found.unknown.total <= mostListed,
      }
    : { by, at, state: 'nothing' };

/** Whether the answer is about the name, because it asked at the name or lists the same binding. */
export const isAbout = (answer: NameAnswer | undefined, at: typeof NameAt.Type): boolean => {
  if (!answer?.at || answer.at.side !== at.side) {
    return false;
  }

  if (at.last !== undefined) {
    return Equal.equals(answer.at, at);
  }

  const { path, line, character } = at;
  const found = answer.state === 'found' ? answer.found : undefined;

  const local = found?.passedIn ? [] : (found?.definitions.places ?? []);
  const listed = found ? [...local, ...found.uses.places] : [];

  const isListed = listed.some((place) => {
    const isInLine = place.path === path && place.line === line;

    return isInLine && place.start <= character && character < place.end;
  });

  return isListed || Equal.equals(answer.at, at);
};

/** Where the reader went from the list, when that is in the review. */
export const wentTo = (answer: NameAnswer | undefined): typeof NamePlace.Type | undefined => {
  if (answer?.state !== 'found' || answer.row === undefined) {
    return undefined;
  }

  const place = placesOf(answer)[answer.row];

  if (place?.file === undefined) {
    return undefined;
  }

  const { file: index, line, start, end } = place;

  return { index, side: answer.at?.side === 'before' ? 'left' : 'right', line, start, end };
};
