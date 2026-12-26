import { ChangeSet } from '@codemirror/state';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { linesFrom } from '../../../core/lineRanges.ts';
import type { Box } from './box.ts';
import { diffComments } from './comments.ts';

/** Types in the box that was drawn last. */
let typeText = (_text: string): void => {};

// A real box needs a browser.
vi.mock(import('./box.ts'), () => ({
  commentBox: (_comment, use) => {
    typeText = (text) => {
      use.type(text, ChangeSet.empty(0));
    };

    return { element: { toggleAttribute: () => {} } } as unknown as Box;
  },
}));

beforeEach(() => {
  vi.stubGlobal('addEventListener', () => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const covered = { lines: linesFrom([], [3]), under: 'new' as const };

/** One version of the review on the page. */
const drawVersion = () => {
  const comments = diffComments({
    layout: () => 'split',
    saveKey: () => 'enter',
    attachments: {
      attach: () => Promise.resolve({ path: '', isPicture: false }),
      readPicture: () => Promise.resolve(''),
    },
    report: { changed: () => {}, dropped: () => {} },
    place: () => {},
    paint: () => {},
    leave: () => {},
    isAway: () => false,
    signal: new AbortController().signal,
  });

  const give = (id: string, text: string) => {
    comments.set([{ kind: 'lines', id, index: 0, text, ...covered }]);
  };

  return { comments, give };
};

test('a newer review shows the text it read, although an older text is still on screen', () => {
  const id = crypto.randomUUID();
  const older = drawVersion();
  const newer = drawVersion();

  older.give(id, 'from one');
  newer.give(id, 'from one plus two');

  expect(newer.comments.find(id)?.text).toBe('from one plus two');
});

test('a text that the reader typed is old too, once the review knows it', () => {
  const id = crypto.randomUUID();
  const older = drawVersion();
  const newer = drawVersion();

  older.give(id, 'from');
  typeText('from one');
  older.give(id, 'from one');
  newer.give(id, 'from one plus two');

  expect(newer.comments.find(id)?.text).toBe('from one plus two');
});

test.for([
  ['typed more', 'from one x'],
  ['deleted some', 'from'],
  ['emptied it', ''],
] as const)('a newer review goes on with the text after the reader %s', ([, typed]) => {
  const id = crypto.randomUUID();
  const older = drawVersion();
  const newer = drawVersion();

  older.give(id, 'from one');
  typeText(typed);
  newer.give(id, 'from one');

  expect(newer.comments.find(id)?.text).toBe(typed);
});

test('a newer review goes on with a new comment that it knows only the first letter of', () => {
  const older = drawVersion();
  const newer = drawVersion();

  older.comments.add(0, covered);

  const id = older.comments.editing()?.id ?? '';

  typeText('why');
  newer.give(id, 'w');

  expect(newer.comments.find(id)?.text).toBe('why');
});
