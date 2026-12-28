import { ChangeSet } from '@codemirror/state';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { linesFrom } from '../../../core/lineRanges.ts';
import { noFile } from '../../../core/review.ts';
import type { Box } from './box.ts';
import { diffComments } from './comments.ts';
import type { Comment, DiffComment } from './lines.ts';

/** What a test does in a box. */
interface Handle {
  readonly type: (text: string) => void;
  /** Starts a copy. What it returns ends it, with a link or with what went wrong. */
  readonly attach: () => (link: string, problem?: string) => Promise<void>;
}

/** The boxes in the order they were drawn. */
let boxes: Handle[] = [];

// A real box needs a browser. In this one, a file always goes to the end of the text.
vi.mock(import('./box.ts'), () => ({
  commentBox: (comment, use) => {
    let { text } = comment;
    let problem = '';
    let copying: Promise<void> | undefined;

    const type = (next: string) => {
      const typed = ChangeSet.of({ from: 0, to: text.length, insert: next }, text.length);

      text = next;
      use.type(next, typed);
    };

    const attach = () => {
      const { promise, resolve } = Promise.withResolvers<undefined>();

      copying = promise;

      return async (link: string, failed = '') => {
        copying = undefined;
        problem = failed;

        if (link !== '') {
          type(text + link);
        }

        resolve(undefined);
        await promise;
      };
    };

    boxes.push({ type, attach });

    return {
      element: { toggleAttribute: () => {} },
      field: { close: () => {}, selected: () => ({ from: 0, to: 0 }) },
      follow: (_typed: unknown, next: string) => {
        text = next;
      },
      attaching: () => copying,
      problem: () => problem,
      say: (next: string) => {
        problem = next;
      },
    } as unknown as Box;
  },
}));

beforeEach(() => {
  boxes = [];
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('CSS', { highlights: new Map() });
  vi.stubGlobal('Highlight', Set);

  vi.stubGlobal('reportError', (error: unknown) => {
    throw error;
  });
});

afterEach(() => {
  opened.forEach((comments) => {
    comments.close();
  });

  opened = [];
  vi.unstubAllGlobals();
});

const covered = { lines: linesFrom([], [3]), under: 'new' as const };
const files = [{ path: 'a.ts' }, { path: 'b.ts' }];
const link = '[server.log](/data/server.log)';

let opened: ReturnType<typeof diffComments>[] = [];

/** The comments of one diff, and what it told the review about them. */
const open = (aside: boolean, version = files) => {
  const told: DiffComment[] = [];
  const starts: (string | undefined)[] = [];

  const comments = diffComments({
    files: version,
    aside,
    layout: () => 'split',
    saveKey: () => 'enter',
    attachments: {
      attach: () => Promise.reject(new Error('The boxes of this test attach nothing.')),
      readPicture: () => Promise.resolve(''),
    },
    report: {
      changed: (comment, before) => {
        starts.push(before);
        told.push(comment);
      },
      dropped: () => {},
    },
    place: () => {},
    paint: () => {},
    leave: () => {},
    isAway: () => false,
    signal: new AbortController().signal,
  });

  opened.push(comments);

  return { comments, told, starts };
};

const given = (text: string): Comment => ({ kind: 'lines', id: 'one', index: 1, text, ...covered });

const lastBox = () => {
  const box = boxes.at(-1);

  if (!box) {
    throw new Error('No comment is drawn.');
  }

  return box;
};

/** Both diffs show one comment, and a file is on its way to it beside the main diff. */
const attachBeside = () => {
  const main = open(false);
  const beside = open(true);

  main.comments.set([given('see ')]);

  const inMain = lastBox();

  beside.comments.set([given('see ')]);

  return { main, beside, inMain, finish: lastBox().attach() };
};

test('a file that was on its way when the area closed is in the comment', async () => {
  const { main, beside, finish } = attachBeside();

  beside.comments.close();
  await finish(link);

  expect(main.comments.find('one')?.text).toBe('see ' + link);
  expect(main.told.map(({ text }) => text)).toEqual(['see ' + link]);
});

test.for(['see ', ''])(
  'a file that came to the comment "%s" right before the area closed is not lost',
  async (text) => {
    const main = open(false);
    const beside = open(true);

    if (text === '') {
      beside.comments.add(1, covered);
    } else {
      main.comments.set([given(text)]);
      beside.comments.set([given(text)]);
    }

    // The review does not answer to what the closing diff says.
    await lastBox().attach()(link);
    beside.comments.close();

    expect(main.told.map((comment) => comment.text)).toEqual([text + link]);
  },
);

test('a comment that the review knows is not said again when the area closes', () => {
  const main = open(false);
  const beside = open(true);

  main.comments.set([given('see ')]);
  beside.comments.set([given('see ')]);
  beside.comments.close();

  expect(main.told).toEqual([]);
});

test('an empty comment is there once its file is, although the area closed', async () => {
  const main = open(false);
  const beside = open(true);

  beside.comments.add(1, covered);

  const finish = lastBox().attach();

  beside.comments.close();
  await finish(link);

  expect(main.told).toEqual([{ ...given(link), id: expect.any(String) as string }]);
  expect(main.comments.find(main.told[0]?.id ?? '')?.text).toBe(link);
});

test('what the reader wrote in the main diff in the meantime stays', async () => {
  const { main, beside, inMain, finish } = attachBeside();

  beside.comments.close();
  inMain.type('see the log ');
  await finish(link);

  expect(main.told.at(-1)?.text).toBe('see the log ' + link);
});

test('a comment that was deleted in the meantime stays away', async () => {
  const { main, beside, finish } = attachBeside();

  beside.comments.close();
  main.comments.set([]);
  await finish(link);

  expect(main.told).toEqual([]);
  expect(main.comments.find('one')).toBeUndefined();
});

test.for(['see ', ''])('the main diff says why no file came to the comment "%s"', async (text) => {
  const main = open(false);
  const beside = open(true);

  if (text === '') {
    beside.comments.add(1, covered);
  } else {
    main.comments.set([given(text)]);
    beside.comments.set([given(text)]);
  }

  const finish = lastBox().attach();

  beside.comments.close();
  await finish('', 'Could not attach server.log.');

  const { problems } = main.comments.writing([]);

  expect(Array.from(problems?.values() ?? [])).toEqual(['Could not attach server.log.']);
});

test('a new comment goes to no file of a newer review, where the numbers are others', async () => {
  const beside = open(true);

  beside.comments.add(1, covered);

  const finish = lastBox().attach();
  const newer = open(false, [{ path: 'b.ts' }, { path: 'c.ts' }]);

  beside.comments.close();
  await finish(link);

  expect(newer.told.map(({ index, text }) => [index, text])).toEqual([[noFile, link]]);
});

test('a late attachment leaves the starting text to the review that confirmed it', async () => {
  const { main, beside, finish } = attachBeside();

  beside.comments.close();
  await finish(link);

  expect(main.told).toEqual([given('see ' + link)]);
  expect(main.starts).toEqual([undefined]);
});
