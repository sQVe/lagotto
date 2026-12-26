import type { FileDiffMetadata } from '@pierre/diffs';

import type { CommentKey } from '../../../core/choices/choices.ts';
import type { LineRange } from '../../../core/lineRanges.ts';
import type { ShownComment } from '../../../core/review.ts';
import type { Layout } from '../layout/place.ts';
import type { Note } from '../pages/pageRenderer/pageRenderer.ts';
import { readRows } from '../partMarks/changedRows.ts';
import type { Row } from '../prose/markdown.ts';
import { showTie } from '../prose/rowNotes.ts';
import { boundary } from '../selection/codeRange.ts';
import { isAttaching } from './attaching.ts';
import { commentBox } from './box.ts';
import type { Attachments, Box } from './box.ts';
import { handingOver } from './handingOver.ts';
import type { Drawn } from './handingOver.ts';
import { lastLine, placeOn, stretchOn } from './lines.ts';
import type { Around, Comment, Covered, Numbered } from './lines.ts';
import type { Typed } from './markdownField/markdownField.ts';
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

interface Entry {
  comment: Comment;
  readonly box: Box;
  /** The longest text since the edit began, so that emptying it by mistake can be undone. */
  fullest: string;
}

interface Context extends Drawn {
  readonly layout: () => Layout;
  /** The key that the reader chose to save a comment with. */
  readonly saveKey: () => typeof CommentKey.Type;
  readonly attachments: Attachments;
  readonly report: {
    readonly changed: (comment: Comment) => void;
    /** A comment went away, with the text to bring back. */
    readonly dropped: (comment: Comment) => void;
  };
  /** Other comments are there now, so the pages need other boxes. */
  readonly place: () => void;
  /** Something else is lit up. */
  readonly paint: () => void;
  /** An edit ended with a key. */
  readonly leave: () => void;
  /** Whether the reader has put the focus somewhere outside the diff. */
  readonly isAway: () => boolean;
  readonly signal: AbortSignal;
}

/** What was typed in the boxes, for a newer version of the review to go on with. */
export interface Writing {
  readonly texts: ReadonlyMap<string, string>;
  /** What went wrong with the files of a comment. */
  readonly problems?: ReadonlyMap<string, string>;
  /** The comment with the cursor, and what is selected in it. */
  readonly cursor?: {
    readonly id: string;
    readonly from: number;
    readonly to: number;
    /** Which page of code in its file it is on. */
    readonly part?: number;
  };
}

/** A comment as the review knows it. */
export type KnownText = Pick<Comment, 'id' | 'text'>;

export interface Comments {
  /** Those that are not about lines have no place here. */
  readonly set: (next: readonly (typeof ShownComment.Type)[]) => void;
  /** Starts a new comment, and puts the cursor in it once it is drawn. */
  readonly add: (index: number, covered: Covered) => void;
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
  /** Redraws without ending the edit of the comment that has the focus. */
  readonly keepFocus: (action: () => void) => void;
  /** Puts the cursor back in its comment as soon as that is drawn, or in a new one, which it returns. */
  readonly restoreFocus: () => HTMLElement | undefined;
  /** The comment that is being written, also while its page is drawn again. */
  readonly editing: () => Comment | undefined;
  readonly find: (id: string) => Comment | undefined;
  /** Leaves out the texts that the review already knows. */
  readonly writing: (known: readonly KnownText[]) => Writing;
  /** Ends once no file is on its way to a comment, and is nothing when none is. */
  readonly attaching: () => Promise<unknown> | undefined;
  /** Goes on with what was typed in an older version of the review. */
  readonly write: (older: Writing) => void;
  readonly close: () => void;
}

/** The comments as one diff shows them. */
interface Copy {
  /** Leaves out a text that the review gave, because it can have a newer one by now. */
  readonly unknownText: (id: string) => string | undefined;
  /** Takes what the reader typed in another copy, which leaves the text there as given. */
  readonly follow: (id: string, typed: Typed, text: string) => void;
  /** Whether a comment has text while the review still knows it as empty, or not at all. */
  readonly isAhead: () => boolean;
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

/**
 * The diffs on screen, two of which can show the same comment. They do not wait for the review to
 * pass on what is typed, because the reader can have typed more by then.
 */
const copies = new Set<Copy>();

/** Whether a comment waits for a file, or its first text is still on its way to the review. */
export const isSendingComment = (): boolean =>
  isAttaching() || Array.from(copies).some((copy) => copy.isAhead());

/** Whether the reader is in a comment without text, or one is still on its way to the review. */
export const isStartingComment = (): boolean => {
  const empty = document.activeElement?.closest('.comment[data-empty]');

  return empty instanceof Element || isSendingComment();
};

export const diffComments = ({
  files,
  aside,
  layout,
  saveKey,
  attachments,
  report,
  place,
  paint,
  leave,
  isAway,
  signal,
}: Context): Comments => {
  let entries = new Map<string, Entry>();
  /** The texts of the comments as the review last gave them. */
  let given = new Map<string, string>();
  let pointed: string | undefined;
  let focused: string | undefined;
  /** The comment to put the cursor in once it is drawn. */
  let wanted: string | undefined;
  let isHeld = false;
  let isPressing = false;
  let waiting: (() => void)[] = [];

  const finishPress = () => {
    const ready = isPressing || signal.aborted ? [] : waiting;

    waiting = waiting.slice(ready.length);

    for (const action of ready) {
      action();
    }
  };

  /** Lets a click end where it began, because the code moves up when a comment goes away. */
  const afterPress = (action: () => void) => {
    waiting.push(action);
    finishPress();
  };

  const lit = () => pointed ?? focused;

  const commentsIn = (index: number) =>
    Array.from(entries.values(), ({ comment }) => comment).filter(
      (comment) => comment.index === index,
    );

  const showLit = () => {
    const id = lit();

    for (const [other, { box }] of entries) {
      box.element.toggleAttribute('data-lit', other === id);
      box.element.toggleAttribute('data-faint', id !== undefined && other !== id);
      box.element.toggleAttribute('data-open', other === focused);
    }

    paint();
  };

  const forget = (id: string) => {
    const entry = entries.get(id);

    entries.delete(id);
    pointed = pointed === id ? undefined : pointed;
    focused = focused === id ? undefined : focused;
    wanted = wanted === id ? undefined : wanted;
    entry?.box.field.close();
  };

  const drop = (id: string, text: string) => {
    const entry = entries.get(id);

    if (!entry) {
      return;
    }

    forget(id);
    report.dropped({ ...entry.comment, text });
    place();
    showLit();
  };

  const dropEmpty = (id: string) => {
    const entry = entries.get(id);
    const isWaiting = entry?.box.attaching() !== undefined;

    if (focused !== id && !isWaiting && entry?.comment.text.trim() === '') {
      drop(id, entry.fullest);
    }
  };

  const finish = (id: string) => {
    focused = focused === id ? undefined : focused;
    showLit();

    afterPress(() => {
      dropEmpty(id);
    });
  };

  /** Gives up on putting the cursor back, because the reader went on somewhere else. */
  const letGo = () => {
    const id = wanted;

    if (isHeld && id !== undefined) {
      isHeld = false;
      wanted = undefined;
      finish(id);
    }
  };

  const press = ({ type }: Event) => {
    isPressing = type === 'pointerdown';

    if (isPressing) {
      letGo();
    } else {
      setTimeout(finishPress);
    }
  };

  const listen = { signal, capture: true };

  globalThis.addEventListener('pointerdown', press, listen);
  globalThis.addEventListener('pointerup', press, listen);
  // Dragging something out of the page ends the press without letting go.
  globalThis.addEventListener('pointercancel', press, listen);

  const copy: Copy = {
    unknownText: (id) => {
      const text = entries.get(id)?.comment.text;

      return text === given.get(id) ? undefined : text;
    },
    follow: (id, typed, text) => {
      const entry = entries.get(id);

      if (entry) {
        entry.comment = { ...entry.comment, text };
        entry.box.follow(typed, text);
      }
    },
    isAhead: () =>
      Array.from(entries).some(([id, { comment }]) => {
        const known = given.get(id) ?? '';

        return comment.text.trim() !== '' && known.trim() === '';
      }),
  };

  const others = () => Array.from(copies).filter((one) => one !== copy);

  copies.add(copy);

  const make = (known: Comment): Entry => {
    const { id } = known;
    const texts = others().flatMap((other) => other.unknownText(id) ?? []);
    const comment = { ...known, text: texts[0] ?? known.text };

    const use = {
      type: (text: string, typed: Typed) => {
        const entry = entries.get(id);

        if (entry) {
          entry.comment = { ...entry.comment, text };

          if (text.trim() !== '' && text.length >= entry.fullest.length) {
            entry.fullest = text;
          }

          report.changed(entry.comment);

          for (const other of others()) {
            other.follow(id, typed, text);
          }
        }
      },
      remove: () => {
        drop(id, entries.get(id)?.comment.text ?? '');
        leave();
      },
      leave,
      saveKey,
      focus: () => {
        const entry = entries.get(id);

        // The window can get the focus back, or the page can be drawn again, in the middle of an edit.
        if (entry && focused !== id) {
          entry.fullest = entry.comment.text;
        }

        focused = id;
        letGo();
        showLit();
      },
      blur: () => {
        const isBehind = document.querySelector('dialog:modal') !== null;

        // The window or a dialog can take the focus without the reader leaving the comment.
        if (!isHeld && !isBehind && document.hasFocus()) {
          finish(id);
        }
      },
      attached: () => {
        dropEmpty(id);
      },
      point: (over: boolean) => {
        const next = over ? id : undefined;

        if (pointed !== next) {
          pointed = next;
          showLit();
        }
      },
    };

    const box = commentBox(comment, use, attachments);

    return { comment, box, fullest: comment.text };
  };

  const set: Comments['set'] = (all) => {
    const next = all.filter((comment) => comment.kind === 'lines');
    const now = new Map(next.map((comment) => [comment.id, comment]));
    const gone = Array.from(given.keys()).filter((id) => !now.has(id) && entries.has(id));
    const added = next.filter(({ id }) => !entries.has(id) && !given.has(id));

    given = new Map(next.map(({ id, text }) => [id, text]));

    if (gone.length === 0 && added.length === 0) {
      return;
    }

    gone.forEach(forget);

    for (const comment of added) {
      entries.set(comment.id, make(comment));
    }

    const inOrder = next.flatMap(({ id }) => {
      const entry = entries.get(id);

      return entry ? [[id, entry] as const] : [];
    });

    // Keeps the comments that the review does not know yet, after the others.
    entries = new Map([...inOrder, ...entries]);
    place();
    showLit();
  };

  const start = (comment: Comment) => {
    entries.set(comment.id, make(comment));
    place();
    showLit();
  };

  const add = (index: number, covered: Covered) => {
    const id = crypto.randomUUID();

    letGo();
    wanted = id;
    start({ kind: 'lines', id, index, text: '', ...covered });
  };

  const notesOn: Comments['notesOn'] = ({ index }, diff, around) => {
    const here = Array.from(entries.values()).filter(({ comment }) => comment.index === index);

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

  const notesInRows: Comments['notesInRows'] = (index, rows) => {
    const notes = new Map<Row | undefined, HTMLElement[]>();
    const here = Array.from(entries.values()).filter(({ comment }) => comment.index === index);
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

  const passes: Comments['passes'] = (index, hidden) => {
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

  const paintCharacters: Comments['paintCharacters'] = (pages, rows) => {
    const found = [...pages.flatMap(rangesOnPage), ...rows.flatMap(rangesInRow)];

    const current = found.filter(({ id }) => id === lit());

    showAll(found.map(({ range }) => range));
    showCurrent(current.map(({ range }) => range));
  };

  const editing = () => entries.get(focused ?? wanted ?? '')?.comment;

  const keepFocus = (action: () => void) => {
    if (isHeld || focused === undefined) {
      action();

      return;
    }

    const id = focused;

    isHeld = true;

    try {
      action();

      if (entries.get(id)?.box.field.hasFocus() !== true) {
        wanted ??= id;
      }
    } finally {
      isHeld = wanted === id;
    }
  };

  const restoreFocus = () => {
    const id = wanted;
    const box = id === undefined ? undefined : entries.get(id)?.box;

    if (id === undefined || box?.element.isConnected !== true) {
      return undefined;
    }

    const isNew = !isHeld;
    const isTaken = isHeld && isAway();

    wanted = undefined;

    if (isTaken) {
      isHeld = false;
      finish(id);

      return undefined;
    }

    box.field.focus();
    isHeld = false;

    // The reader can have scrolled away from a comment that they already write in.
    return isNew ? box.element : undefined;
  };

  const writing: Comments['writing'] = (known) => {
    const saved = new Map(known.map(({ id, text }) => [id, text]));
    const all = Array.from(entries, ([id, { comment }]) => [id, comment.text] as const);
    const texts = new Map(all.filter(([id, text]) => saved.get(id) !== text));
    const id = focused ?? '';
    const field = entries.get(id)?.box.field;

    const said = Array.from(entries, ([other, { box }]) => [other, box.problem()] as const);
    const problems = new Map(said.filter(([, problem]) => problem !== ''));

    return { texts, problems, ...(field ? { cursor: { id, ...field.selected() } } : {}) };
  };

  const attaching = () => {
    const all = Array.from(entries.values()).flatMap(({ box }) => box.attaching() ?? []);

    return all.length > 0 ? Promise.all(all) : undefined;
  };

  const write = ({ texts, problems, cursor }: Writing) => {
    problems?.forEach((problem, id) => entries.get(id)?.box.say(problem));

    for (const [id, entry] of entries) {
      const text = texts.get(id) ?? entry.comment.text;

      if (text !== entry.comment.text) {
        entry.comment = { ...entry.comment, text };
        entry.box.replace(text);
      }
    }

    if (cursor && entries.has(cursor.id)) {
      entries.get(cursor.id)?.box.field.select(cursor.from, cursor.to);
      wanted = cursor.id;
      isHeld = true;
      place();
    }
  };

  const handover = handingOver({
    files,
    aside,
    find: (id) => entries.get(id),
    start,
    changed: report.changed,
  });

  const close = () => {
    entries = handover.close(entries, given, () => {
      copies.delete(copy);
    });

    showAll([]);
    showCurrent([]);
  };

  return {
    set,
    add,
    notesOn,
    notesInRows,
    markRows: (index, rows) => markRows(rows, commentsIn(index), lit()),
    paintPage,
    fits: (covered, diff, around) =>
      placeOn(readRows(diff, layout()), covered, around) !== undefined,
    passes,
    paintCharacters,
    keepFocus,
    restoreFocus,
    editing,
    find: (id) => entries.get(id)?.comment,
    writing,
    attaching,
    write,
    close,
  };
};
