import { ChangeSet } from '@codemirror/state';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { linesFrom } from '../../../core/lineRanges.ts';
import type { Box } from './box.ts';
import { diffComments, isSendingComment, isStartingComment } from './comments.ts';
import type { Comment } from './lines.ts';

/** An element that only knows whether it is in a comment without text. */
class FakeElement {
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

    element.isInEmpty = comment.text === '';
    page.activeElement = element;

    typeText = (text) => {
      element.isInEmpty = text === '';
      use.type(text, ChangeSet.empty(0));
    };

    const field = { close: () => {} };

    return { element, field, attaching: () => undefined } as unknown as Box;
  },
}));

const covered = { lines: linesFrom([], [3]), under: 'new' as const };

/** The comments of a diff. What the reader types stays on its way to the review until `deliver`. */
const prepare = () => {
  let sent: readonly Comment[] = [];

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
