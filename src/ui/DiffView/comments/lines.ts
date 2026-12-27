import { addLines, holdsLine, linesFrom, noLines } from '../../../core/lineRanges.ts';
import type { LineRange } from '../../../core/lineRanges.ts';
import type { ShownComment, ShownLinesComment } from '../../../core/review.ts';
import type { Side } from '../layout/place.ts';
import { linesOn, selectedRows } from '../partMarks/changedRows.ts';
import type { Edge, PatchRow } from '../partMarks/changedRows.ts';

export type DiffComment = Exclude<typeof ShownComment.Type, { kind: 'review' }>;
export type Comment = typeof ShownLinesComment.Type;

type Version = Comment['under'];

/** What a comment is about. */
export type Covered = Pick<Comment, 'lines' | 'characters' | 'under'>;

/** The selected part of a page. A side without an edge goes on past the page. */
export interface SelectedPage {
  readonly rows: readonly PatchRow[];
  readonly side: Side;
  readonly first?: Edge | undefined;
  readonly last?: Edge | undefined;
}

/** What is hidden right after a page, or the end of the file, or another page. */
export type After = LineRangeByVersion | 'end' | 'page';

type LineRangeByVersion = Readonly<Record<Version, LineRange>>;

export interface Around {
  /** Whether it is the first page of its file. */
  readonly isFirst: boolean;
  /** What is hidden right before it. */
  readonly before?: LineRangeByVersion | undefined;
  readonly after: After;
}

/** A drawn line, with its number in each version that its column shows. */
export type Numbered = Partial<Record<Version, number>>;

/** Where the joining line of a comment runs in a column, and beside which lines it is solid. */
export interface Stretch {
  readonly from: number;
  readonly to: number;
  readonly solid: ReadonlySet<number>;
  /** Whether the comment also covers lines on a later page. */
  readonly goesOn: boolean;
}

/** The same about a deleted file, which can show its code as if the new version had it. */
export const aboutDeleted = ({ lines, ...covered }: Covered): Covered => ({
  ...covered,
  lines: { ...noLines, old: addLines(lines, { ...noLines, old: lines.new }).old },
  under: 'old',
});

const versionOf = (side: Side): Version => (side === 'left' ? 'old' : 'new');

const other = (version: Version): Version => (version === 'old' ? 'new' : 'old');

/** The rows of a page that a selection touches, in the version it was made in. */
const touchedRows = ({ rows, side, first, last }: SelectedPage) => {
  const [from, to] = selectedRows(rows, side, first, last);

  return linesOn(rows, side).filter(({ row }) => row >= from && row < to);
};

/** Where a selection starts in its first line, or 0 when it starts past the end of the one before. */
const startIn = (page: SelectedPage) => {
  const { rows, side, first } = page;
  const isTouched = first && linesOn(rows, side)[first.line] === touchedRows(page)[0];

  return isTouched === true ? first.offset : 0;
};

/** Where it ends in its last line, or the end of that line when it stops before the next one. */
const endIn = (page: SelectedPage, length: number) => {
  const { rows, side, last } = page;
  const isTouched = last && linesOn(rows, side)[last.line] === touchedRows(page).at(-1);

  return isTouched === true ? Math.min(last.offset, length) : length;
};

/** Whether a selection leaves out only space around the text of its first and last line. */
const isWhole = (from: number, to: number, first?: PatchRow, last?: PatchRow) => {
  const [start] = first?.text ?? [0];
  const [, end] = last?.text ?? [0, 0];

  return from <= start && to >= end;
};

/** Which characters of its lines a selection covers, unless it leaves out only space around them. */
const charactersIn = (pages: readonly SelectedPage[]): Covered['characters'] => {
  const touched = pages.filter((page) => touchedRows(page).length > 0);
  const start = touched[0];
  const end = touched.at(-1);
  const isStretch = pages[0]?.first !== undefined && pages.at(-1)?.last !== undefined;

  if (!isStretch || !start || !end) {
    return undefined;
  }

  const last = touchedRows(end).at(-1);
  const from = startIn(start);
  const to = endIn(end, last?.length ?? 0);

  return isWhole(from, to, touchedRows(start)[0], last) ? undefined : [from, to];
};

/**
 * Says what a selection within one file is about, given its pages from the top. An unchanged line
 * that is selected in both versions counts as new.
 */
export const coverSelection = (
  pages: readonly SelectedPage[],
  isQuiet: boolean,
): Covered | undefined => {
  const covered = new Map<PatchRow, Set<Version>>();

  for (const page of pages) {
    for (const row of touchedRows(page)) {
      const isUnchanged = row.old !== undefined && row.new !== undefined;
      // Without whitespace changes, both sides show the new version of an unchanged line.
      const version = isQuiet && isUnchanged ? 'new' : versionOf(page.side);

      covered.set(row, (covered.get(row) ?? new Set<Version>()).add(version));
    }
  }

  const listed = Array.from(new Set(pages.map(({ rows }) => rows))).flat();

  const lines = listed.flatMap((row) => {
    const versions = covered.get(row);

    if (!versions) {
      return [];
    }

    const version: Version = versions.has('new') ? 'new' : 'old';

    return [{ version, line: row[version] ?? 0 }];
  });

  const last = lines.at(-1);

  if (!last) {
    return undefined;
  }

  const numbers = (version: Version) =>
    lines.flatMap((one) => (one.version === version ? one.line : []));

  const isOneVersion = new Set(lines.map(({ version }) => version)).size === 1;
  // Only the first page of one stretch has a start, and only its last page has an end.
  const isStartedAgain = pages.slice(1).some(({ first }) => first !== undefined);
  const isEndedBefore = pages.slice(0, -1).some((page) => page.last !== undefined);
  const isOneStretch = !isStartedAgain && !isEndedBefore;
  const characters = isOneVersion && isOneStretch ? charactersIn(pages) : undefined;

  return {
    lines: linesFrom(numbers('old'), numbers('new')),
    under: last.version,
    ...(characters ? { characters } : {}),
  };
};

/** The line that a comment sits under. */
export const lastLine = ({ lines, under }: Covered): number => lines[under].at(-1)?.[1] ?? 0;

const isHidden = (lines: After | undefined, version: Version, line: number) =>
  typeof lines === 'object' && line >= lines[version][0] && line <= lines[version][1];

/** Whether a page is the one to show a line at, when it is drawn there or hidden beside it. */
const holds = (
  numbers: readonly number[],
  version: Version,
  line: number,
  { isFirst, before, after }: Around,
) => {
  const first = numbers[0];
  const last = numbers.at(-1);

  if (isHidden(after, version, line)) {
    return true;
  }

  // A page can have only lines of the other version, and then another page can have the line.
  if (first === undefined || last === undefined) {
    const isOnlyPage = isFirst && after === 'end';
    const isAbove = isFirst && isHidden(before, version, line);

    return isOnlyPage || isAbove;
  }

  if (line > last) {
    return after === 'end';
  }

  return isFirst || line >= first;
};

/** Where a comment goes on a page: under a line of one version, or nowhere on this page. */
export const placeOn = (
  rows: readonly PatchRow[],
  covered: Covered,
  around: Around,
): { readonly version: Version; readonly line: number } | undefined => {
  const { under } = covered;
  const line = lastLine(covered);
  const numbers = rows.flatMap((row) => row[under] ?? []);

  if (!holds(numbers, under, line, around)) {
    return undefined;
  }

  const near = numbers.findLast((number) => number <= line) ?? numbers[0];

  if (near !== undefined) {
    return { version: under, line: near };
  }

  const beside = rows.flatMap((row) => row[other(under)] ?? []).at(-1);

  return beside === undefined ? undefined : { version: other(under), line: beside };
};

const versions = ['old', 'new'] as const;

/** Finds the lines of a comment in a column, also when it starts or ends on another page. */
export const stretchOn = (
  column: readonly Numbered[],
  { lines }: Pick<Covered, 'lines'>,
): Stretch | undefined => {
  const isIn = (line: Numbered, version: Version) => {
    const number = line[version];

    return number !== undefined && holdsLine(lines[version], number);
  };

  const places = Array.from(column.keys()).filter((place) =>
    versions.some((version) => isIn(column[place] ?? {}, version)),
  );

  const startsAbove = versions.some((version) => {
    const first = column.find((line) => line[version] !== undefined)?.[version] ?? 0;

    return (lines[version][0]?.[0] ?? Infinity) < first;
  });

  const endsBelow = versions.some((version) => {
    const last = column.findLast((line) => line[version] !== undefined)?.[version] ?? Infinity;

    return (lines[version].at(-1)?.[1] ?? 0) > last;
  });

  const from = startsAbove ? 0 : places[0];
  const to = endsBelow ? column.length - 1 : places.at(-1);

  return from === undefined || to === undefined
    ? undefined
    : { from, to, solid: new Set(places), goesOn: endsBelow };
};

const list = new Intl.ListFormat('en-GB', { type: 'conjunction' });

/** Names lines, as in “Lines 13–15 and 32”. The old ones only when there are no new ones. */
export const describeLines = ({ lines }: Pick<Covered, 'lines'>): string => {
  const isOld = lines.new.length === 0;
  const ranges = isOld ? lines.old : lines.new;
  const names = ranges.map(([from, to]) => (from === to ? String(from) : from + '–' + to));
  const isOne = ranges.length === 1 && ranges[0]?.[0] === ranges[0]?.[1];
  const word = isOne ? 'line' : 'lines';

  const name = isOld ? 'Old ' + word : word.replace('l', 'L');

  return name + ' ' + list.format(names);
};
