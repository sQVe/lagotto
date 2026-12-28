import { Effect } from 'effect';
import { Story } from 'effect/ui/testing';

import type { ChoiceChanges, Choices } from '../src/core/choices/choices.ts';
import type { Found, Marks, Queued, Review } from '../src/core/review.ts';
import { ReviewMessage } from '../src/ui/ReviewView/definition.ts';
import { ReadReview, SaveChoices, SaveMarks } from '../src/ui/ReviewView/host.ts';
import { ReviewViewNoDeps } from '../src/ui/ReviewView/ReviewView.ts';

type FoundLine = (typeof Found.Type)['lines'][number];

export const review: typeof Review.Type = {
  id: 'loaded',
  folder: '/work/topic',
  repository: '/work/.git',
  branch: 'topic',
  base: 'main',
  files: [
    {
      path: 'one.ts',
      status: 'M',
      first: 0,
      pages: [1],
      group: 'code',
      additions: 1,
      deletions: 1,
    },
    {
      path: 'pnpm-lock.yaml',
      status: 'A',
      first: 1,
      pages: [1],
      group: 'generated',
      reason: 'lock file',
      additions: 1,
      deletions: 0,
    },
  ],
};

export const choices = (grouping: 'folder' | 'kind'): typeof Choices.Type => ({
  grouping,
  rendered: true,
  layout: 'automatic',
  oneFile: false,
  wrap: true,
  hideWhitespace: true,
  sidebar: true,
  hide: '',
  hideEverywhere: '',
  elsewhere: {},
  names: {},
  compareWith: {},
  font: '',
  textSize: 13,
  tabWidth: 4,
  syntaxTheme: 'lagotto',
  commentKey: 'shiftEnter',
  letters: true,
  editor: '',
});

export const marks = { viewed: [], parts: [], changed: [], queue: [], cleared: [] };

export const loaded = ReviewMessage.LoadedReview({
  comments: { shown: [] },
  repositories: [],
  review,
  marks,
  choices: choices('kind'),
});

/** What the host finds since an earlier load, by default two edits in one file. */
export const foundSince = (
  found: Partial<ReturnType<typeof ReviewMessage.FoundSince>> = {},
): ReturnType<typeof ReviewMessage.FoundSince> =>
  ReviewMessage.FoundSince({
    version: 0,
    opened: 1,
    when: '14:20',
    isCopied: false,
    edits: 2,
    files: [{ path: 'c.ts', status: 'M', group: 'code', additions: 2, deletions: 0, isAll: true }],
    ...found,
  });

const opened = Story.make(ReviewViewNoDeps, {});

type ReviewStory = Effect.Success<typeof opened>;

const startWith = (shown: typeof Review.Type, chosen: typeof Choices.Type): typeof opened =>
  Effect.map(opened, (story) =>
    story.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({
        comments: { shown: [] },
        repositories: [],
        review: shown,
        marks,
        choices: chosen,
      }),
    ),
  );

export const mixed = {
  ...review,
  files: ['src/a.ts', 'src/a.test.ts', 'docs/guide.md'].map((path, index) => ({
    path,
    status: 'M',
    first: index,
    pages: [1],
    group: 'code' as const,
    additions: 1,
    deletions: 0,
  })),
};

export const pick = (changes: typeof ChoiceChanges.Type): typeof ReviewMessage.Type =>
  ReviewMessage.PickedChoices({ changes });

export const saved = (changes: typeof ChoiceChanges.Type): typeof ReviewMessage.Type =>
  ReviewMessage.SavedChoices({ changes });

// Three lines of the whole diff change only in whitespace. A gap hides code on both sides.
export const spaced: typeof Review.Type = {
  ...review,
  files: [
    {
      path: 'one.ts',
      status: 'M',
      first: 0,
      pages: [4],
      gaps: [[1, 1, 4]],
      group: 'code',
      additions: 2,
      deletions: 2,
      quiet: {
        first: 1,
        pages: [1],
        additions: 1,
        deletions: 0,
        shown: { old: [], new: [[6, 6]] },
        all: { old: [[5, 6]], new: [[5, 6]] },
        starts: { quiet: [[5, 5]], whole: [[5, 5]] },
      },
    },
  ],
};

const five: typeof Marks.Type = {
  viewed: [],
  parts: [{ index: 0, lines: { old: [], new: [[5, 5]] }, left: 3 }],
  changed: [],
  queue: [],
  cleared: [],
};

export const spacedReview = ReviewMessage.LoadedReview({
  comments: { shown: [] },
  repositories: [],
  review: spaced,
  marks: five,
  choices: choices('kind'),
});

export const saveMark = (index: number, viewed: boolean): ReturnType<typeof SaveMarks.make> =>
  SaveMarks.make({ marks: [{ index, viewed }] });

export const press = (index: number): typeof ReviewMessage.Type =>
  ReviewMessage.TurnedFile({ index });

export const foundLine = (file: number, line: number, count = 1): FoundLine => ({
  file,
  line,
  count,
  kind: 'added',
  places: [
    [0, line],
    [0, line],
  ],
  starts: [5],
  excerpt: ['call ', 'retry', '();'],
});

export const answer = (
  query: string,
  lines: readonly FoundLine[],
  more = false,
): typeof ReviewMessage.Type =>
  ReviewMessage.FoundText({ query, found: { lines, more, hidden: 0 } });

export const startTextSearch = (query: string): typeof opened =>
  Effect.map(startWith(mixed, choices('kind')), (story) => {
    story.send(ReviewMessage.TypedText({ text: query }));

    return story;
  });

export const hiding = (hide: string): typeof Choices.Type => ({ ...choices('kind'), hide });

export const startFilter = (hide: string): typeof opened => startWith(mixed, hiding(hide));

export const savedHide = (hide: string): typeof ReviewMessage.Type =>
  ReviewMessage.SavedChoices({ changes: { elsewhere: { [review.repository]: hide } } });

export const saveHide = (hide: string): ReturnType<typeof SaveChoices.make> =>
  SaveChoices.make({ changes: { elsewhere: { [review.repository]: hide } } });

export const place = (index: number, off = false): typeof Queued.Type & { place: 'review' } => ({
  index,
  place: 'review',
  off,
});

/** Four files in the order 0, 1, 2, 3, two in each folder. */
export const four = {
  ...review,
  files: ['a/one.ts', 'a/two.ts', 'b/one.ts', 'b/two.ts'].map((path, index) => ({
    path,
    status: 'M',
    first: index,
    pages: [1],
    group: 'code' as const,
    additions: 1,
    deletions: 0,
  })),
};

export const startWithFour = (oneFile = false): typeof opened =>
  startWith(four, { ...choices('folder'), oneFile });

export const pressSpace = (story: ReviewStory, index: number): void => {
  story.send(ReviewMessage.TurnedFile({ index }));
  story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index, viewed: true }] }));
};

export const move = (story: ReviewStory, message: typeof ReviewMessage.Type): void => {
  story.send(message).resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [] }));
};
