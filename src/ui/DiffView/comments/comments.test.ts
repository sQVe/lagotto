import { ChangeSet } from '@codemirror/state';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { linesFrom, noLines } from '../../../core/lineRanges.ts';
import { compareDocuments } from '../prose/markdown.ts';
import type { Box } from './box.ts';
import { diffComments, isSendingComment, isStartingComment } from './comments.ts';
import type { Comments } from './comments.ts';
import type { Comment, DiffComment } from './lines.ts';
import { fileAnnotations } from './starting.ts';

/** An element that only knows its comment, and whether that has no text. */
class FakeElement {
  id = '';
  isInEmpty = false;

  closest(): FakeElement | null {
    return this.isInEmpty ? this : null;
  }

  toggleAttribute(): void {}
}

const page = { activeElement: new FakeElement() };

/** Types in the comment that was drawn last. */
let typeText = (_text: string): void => {};

// A real box needs a browser. This one has the cursor as soon as it is drawn.
vi.mock(import('./box.ts'), () => ({
  commentBox: (comment, use) => {
    const element = new FakeElement();

    element.id = comment.id;
    element.isInEmpty = comment.text === '';
    page.activeElement = element;

    typeText = (text) => {
      element.isInEmpty = text === '';
      use.type(text, ChangeSet.empty(0));
    };

    const field = { close: () => {} };

    return {
      element,
      field,
      attaching: () => undefined,
      showPlace: () => {},
    } as unknown as Box;
  },
}));

const covered = { lines: linesFrom([], [3]), under: 'new' as const };

/** The comments of a diff. What the reader types stays on its way to the review until `deliver`. */
const prepare = () => {
  let sent: readonly DiffComment[] = [];

  const comments = diffComments({
    layout: () => 'split',
    saveKey: () => 'enter',
    attachments: {
      attach: () => Promise.resolve({ path: '', isPicture: false }),
      readPicture: () => Promise.resolve(''),
    },
    report: {
      changed: (comment) => {
        sent = [comment];
      },
      dropped: () => {},
    },
    place: () => {},
    paint: () => {},
    leave: () => {},
    isAway: () => false,
    signal: new AbortController().signal,
  });

  const deliver = () => {
    comments.set(sent);
  };

  return { comments, deliver };
};

beforeEach(() => {
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('document', page);
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('CSS', { highlights: new Map() });
  vi.stubGlobal('Highlight', Set);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test('a new comment holds up a load until the review knows its first letter', () => {
  const { comments, deliver } = prepare();

  comments.add(0, covered);
  expect(isStartingComment()).toBe(true);

  typeText('p');
  expect(isStartingComment()).toBe(true);

  deliver();
  expect(isStartingComment()).toBe(false);
  comments.close();
});

test('an emptied comment holds up a load until the review knows its next letter', () => {
  const { comments, deliver } = prepare();

  comments.set([{ kind: 'lines', id: 'one', index: 0, text: 'Why?', ...covered }]);
  typeText('');
  deliver();
  expect(isStartingComment()).toBe(true);

  typeText('p');
  expect(isStartingComment()).toBe(true);

  deliver();
  expect(isStartingComment()).toBe(false);
  comments.close();
});

test('an empty comment that the reader left holds up nothing', () => {
  const { comments } = prepare();

  comments.add(0, covered);
  page.activeElement = new FakeElement();

  expect(isStartingComment()).toBe(false);
  comments.close();
});

const rows = compareDocuments({
  base: '',
  after: 'One\ntwo\nthree.\n',
  pages: [],
  oldPages: [],
  edits: new Map(),
  oldEdits: new Map(),
  whitespace: new Set(),
  editPages: [],
  changed: noLines,
});

/** Comments that the review knows, all on the same line. */
const known = (...ids: readonly string[]): readonly Comment[] => {
  const { lines, under } = covered;

  return ids.map((id) => ({ kind: 'lines', id, index: 0, text: 'Why?', lines, under }));
};

/** The comments that are drawn, from the top. */
const drawn = (comments: Comments) => {
  const notes = comments.notesInRows(0, rows).values();

  return Array.from(notes)
    .flat()
    .map(({ id }) => id);
};

test('a comment that comes back goes between the others on the same line', () => {
  const { comments } = prepare();

  comments.set(known('a', 'b', 'c'));
  comments.set(known('a', 'c'));
  comments.set(known('a', 'b', 'c'));

  expect(drawn(comments)).toEqual(['a', 'b', 'c']);
  comments.close();
});

test('a comment that is being started stays, after the others, when another one comes in', () => {
  const { comments } = prepare();

  comments.set(known('a'));
  comments.add(0, covered);

  const started = comments.editing()?.id;

  comments.set(known('a', 'b'));

  expect(drawn(comments)).toEqual(['a', 'b', started]);
  comments.close();
});

test('another review waits only for a comment whose first letter is on its way', () => {
  const { comments, deliver } = prepare();

  comments.add(0, covered);
  expect(isSendingComment()).toBe(false);

  typeText('p');
  page.activeElement = new FakeElement();
  expect(isSendingComment()).toBe(true);

  deliver();
  expect(isSendingComment()).toBe(false);
  comments.close();
});

test('keeps a file comment apart from the notes on lines in the same file', () => {
  const { comments } = prepare();
  comments.set([...known('line'), { kind: 'file', id: 'file', index: 0, text: 'Split it.' }]);
  expect(comments.find('file')?.text).toBe('Split it.');
  expect(drawn(comments)).toEqual(['line']);
  comments.close();
});

test('only changes to the file boxes rebuild the layout', () => {
  const { comments } = prepare();
  const files = fileAnnotations();
  const draw = vi.fn<() => void>();
  const plan = vi.fn<() => void>();
  const note = { kind: 'file' as const, id: 'file', index: 0, text: 'Split it.' };
  comments.set([note]);
  files.place(comments, plan, draw);
  comments.set([note, ...known('line')]);
  files.place(comments, plan, draw);
  expect(draw).toHaveBeenCalledTimes(1);
  comments.set([{ ...note, id: 'other' }]);
  files.place(comments, plan, draw);
  comments.set([]);
  files.place(comments, plan, draw);
  expect(plan).toHaveBeenCalledTimes(3);
  expect(draw).toHaveBeenCalledTimes(3);
  comments.close();
});
