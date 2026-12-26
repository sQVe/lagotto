import type { FileDiffMetadata } from '@pierre/diffs';

import type { LineRange } from '../../../core/lineRanges.ts';
import type { Layout } from '../layout/place.ts';
import type { Note } from '../pages/pageRenderer/pageRenderer.ts';
import { readRows } from '../partMarks/changedRows.ts';
import type { Row } from '../prose/markdown.ts';
import { showTie } from '../prose/rowNotes.ts';
import { boundary } from '../selection/codeRange.ts';
import type { Box } from './box.ts';
import { lastLine, placeOn, stretchOn } from './lines.ts';
import type { Around, Comment, Covered, Numbered } from './lines.ts';
import { markRows, placeInRows } from './rendered.ts';
import type { RowMark } from './rendered.ts';
import { tiesOn } from './ties.ts';
import { wordsIn } from './words.ts';

/** A drawn page of code. */
interface Page {
  readonly index: number;
  readonly root: ShadowRoot;
}

/** A drawn row of a rendered document. */
interface DrawnRow {
  readonly index: number;
  readonly row: Row;
  readonly text: HTMLElement;
}

export interface LineNotes {
  /** The boxes of a page, each with the line it goes under. */
  readonly notesOn: (
    block: { readonly index: number },
    diff: FileDiffMetadata,
    around: Around,
  ) => readonly Note[];
  /** The boxes under each row of a rendered document that has some. */
  readonly notesInRows: (
    index: number,
    rows: readonly Row[],
  ) => ReadonlyMap<Row | undefined, readonly HTMLElement[]>;
  /** What to draw beside each row of a rendered document. */
  readonly markRows: (index: number, rows: readonly Row[]) => readonly RowMark[];
  /** Whether something about these lines would be drawn on a page. */
  readonly fits: (covered: Covered, diff: FileDiffMetadata, around: Around) => boolean;
  /** Draws the joining lines of a page, and lights up the lines of the comment in use. */
  readonly paintPage: (page: Page) => void;
  /** Whether a joining line runs past lines that are hidden, and in which version. */
  readonly passes: (
    index: number,
    hidden: Readonly<Record<'old' | 'new', LineRange>>,
  ) => Pass | undefined;
  /** Underlines the characters of comments on the drawn pages and rows. */
  readonly paintCharacters: (pages: readonly Page[], rows: readonly DrawnRow[]) => void;
}

interface Context {
  readonly layout: () => Layout;
  readonly lit: () => string | undefined;
  readonly entriesIn: (
    index: number,
  ) => readonly { readonly comment: Comment; readonly box: Box }[];
}

interface Pass {
  readonly version: 'old' | 'new';
  readonly isFaint: boolean;
}

const versionOf = (number: string | undefined) =>
  number === undefined ? undefined : Number(number);

/** The lines of a drawn column, with the numbers that it stands for. */
const numbersIn = (column: Element, lines: readonly HTMLElement[]): readonly Numbered[] =>
  lines.map(({ dataset }) => {
    const number = Number(dataset.line);
    const other = versionOf(dataset.altLine);

    if (column.hasAttribute('data-deletions')) {
      return { old: number };
    }

    if (column.hasAttribute('data-additions')) {
      return { new: number };
    }

    if (dataset.lineType === 'change-deletion') {
      return { old: number };
    }

    return other === undefined ? { new: number } : { new: number, old: other };
  });

/** What is drawn between a line and the next one: comments, and room for lines on the other side. */
const partsBelow = (line: HTMLElement) => {
  const parts: HTMLElement[] = [];
  let next = line.nextElementSibling;

  while (next instanceof HTMLElement && next.dataset.line === undefined) {
    parts.push(next);
    next = next.nextElementSibling;
  }

  return parts;
};

const columnsOf = (root: ShadowRoot) =>
  Array.from(root.querySelectorAll('[data-code]'), (column) => {
    const lines = Array.from(column.querySelectorAll<HTMLElement>('[data-line]'));

    return { column, lines, numbers: numbersIn(column, lines) };
  });

type Column = ReturnType<typeof columnsOf>[number];

/** Side by side, a comment is joined to its lines in the column that it is drawn in. */
const isJoinedIn = ({ column }: Column, { under }: Covered) => {
  const opposite = under === 'old' ? 'data-additions' : 'data-deletions';

  return !column.hasAttribute(opposite);
};

const spanOf = ({ lines, under }: Covered): LineRange => [
  lines[under][0]?.[0] ?? 0,
  lastLine({ lines, under }),
];

/** A part of one drawn line. */
const lineRange = (line: HTMLElement, from: number, to: number): readonly Range[] => {
  const start = boundary(line, from);
  const end = boundary(line, to);

  if (!start || !end) {
    return [];
  }

  const range = document.createRange();

  range.setStart(start.text, start.remaining);
  range.setEnd(end.text, end.remaining);

  return [range];
};

/** The characters of a comment in one column, without lines of the other version between them. */
const textRanges = ({ lines, numbers }: Column, covered: Comment): readonly Range[] => {
  const { characters, under } = covered;
  const [from, to] = spanOf(covered);

  if (!characters) {
    return [];
  }

  return lines.flatMap((line, at) => {
    const number = numbers[at]?.[under] ?? 0;
    // The space before a line says nothing, so it gets no underline.
    const indent = Math.max(0, line.textContent.search(/\S/u));
    const start = number === from ? characters[0] : indent;
    const end = number === to ? characters[1] : line.textContent.length;

    return number >= from && number <= to ? lineRange(line, start, end) : [];
  });
};

/** The lines to light up for a comment, in either column. Characters light up by themselves. */
const linesOf = ({ numbers }: Column, comment: Comment | undefined): ReadonlySet<number> =>
  (comment && !comment.characters ? stretchOn(numbers, comment)?.solid : undefined) ??
  new Set<number>();

/** Two versions of the review can be drawn at once, so each only takes its own ranges away. */
const ownHighlight = (name: string) => {
  let own: readonly Range[] = [];

  return (ranges: readonly Range[]) => {
    const highlight = CSS.highlights.get(name) ?? new Highlight();

    own.forEach((range) => highlight.delete(range));
    ranges.forEach((range) => highlight.add(range));
    own = ranges;
    CSS.highlights.set(name, highlight);
  };
};

export const lineNotes = ({
  layout,
  lit,
  entriesIn,
}: Context): LineNotes & {
  readonly clearHighlights: () => void;
} => {
  const commentsIn = (index: number) => entriesIn(index).map(({ comment }) => comment);

  const notesOn: LineNotes['notesOn'] = ({ index }, diff, around) => {
    const here = entriesIn(index);

    if (here.length === 0) {
      return [];
    }

    const rows = readRows(diff, layout());
    const used = new Set<string>();

    return here
      .toSorted((a, b) => spanOf(a.comment)[0] - spanOf(b.comment)[0])
      .flatMap(({ comment, box }) => {
        const found = placeOn(rows, comment, around);

        if (!found) {
          return [];
        }

        const line = found.version + ':' + found.line;

        const isOwnLine = found.version === comment.under && found.line === lastLine(comment);

        box.showPlace(!isOwnLine);
        box.element.toggleAttribute('data-stacked', used.has(line));
        used.add(line);

        return [{ ...found, element: box.element }];
      });
  };

  const notesInRows: LineNotes['notesInRows'] = (index, rows) => {
    const notes = new Map<Row | undefined, HTMLElement[]>();
    const here = entriesIn(index);
    const inOrder = here.toSorted((a, b) => spanOf(a.comment)[0] - spanOf(b.comment)[0]);

    for (const { comment, box } of inOrder) {
      const spot = placeInRows(rows, comment);

      if (spot) {
        const row = rows[spot.at];
        const boxes = notes.get(row) ?? [];

        box.showPlace(spot.about.length === 0);
        box.element.toggleAttribute('data-stacked', boxes.length > 0);
        notes.set(row, [...boxes, box.element]);
      }
    }

    return notes;
  };

  const paintPage = ({ index, root }: Page) => {
    const here = commentsIn(index);

    if (here.length === 0 && !root.host.hasAttribute('data-commented')) {
      return;
    }

    root.host.toggleAttribute('data-commented', here.length > 0);

    const current = here.find(({ id }) => id === lit());

    for (const column of columnsOf(root)) {
      const joined = here.filter((comment) => isJoinedIn(column, comment));
      const ties = tiesOn(column.numbers, joined, lit());
      const covered = linesOf(column, current);

      column.lines.forEach((line, at) => {
        showTie(line, ties[at]?.beside);
        line.toggleAttribute('data-about', covered.has(at));

        for (const below of partsBelow(line)) {
          showTie(below, ties[at]?.below);
        }
      });
    }
  };

  const passes: LineNotes['passes'] = (index, hidden) => {
    const across = commentsIn(index).filter((comment) => {
      const [from, to] = spanOf(comment);
      const [first, last] = hidden[comment.under];

      return from < first && to > last;
    });

    const [first] = across;
    const id = lit();

    return (
      first && {
        version: first.under,
        isFaint: id !== undefined && !across.some((comment) => comment.id === id),
      }
    );
  };

  const rangesOnPage = ({ index, root }: Page) =>
    columnsOf(root).flatMap((column) =>
      commentsIn(index)
        .filter((comment) => isJoinedIn(column, comment))
        .flatMap((comment) =>
          textRanges(column, comment).map((range) => ({ id: comment.id, range })),
        ),
    );

  const rangesInRow = ({ index, row, text }: DrawnRow) =>
    commentsIn(index).flatMap((comment) =>
      wordsIn(row, comment)
        .flatMap(([from, to]) => lineRange(text, from, to))
        .map((range) => ({ id: comment.id, range })),
    );

  const showAll = ownHighlight('commented');
  const showCurrent = ownHighlight('current-comment');

  const paintCharacters: LineNotes['paintCharacters'] = (pages, rows) => {
    const found = [...pages.flatMap(rangesOnPage), ...rows.flatMap(rangesInRow)];

    const current = found.filter(({ id }) => id === lit());

    showAll(found.map(({ range }) => range));
    showCurrent(current.map(({ range }) => range));
  };

  return {
    notesOn,
    notesInRows,
    markRows: (index, rows) => markRows(rows, commentsIn(index), lit()),
    paintPage,
    fits: (covered, diff, around) =>
      placeOn(readRows(diff, layout()), covered, around) !== undefined,
    passes,
    paintCharacters,
    clearHighlights() {
      showAll([]);
      showCurrent([]);
    },
  };
};
