import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Locator, Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import {
  answer,
  choices,
  four,
  loaded,
  marks,
  mixed,
  move,
  place,
  press,
  pressSpace,
  review,
  saveMark,
  startFilter,
  startWithFour,
} from '../../../../tests/reviewStories.ts';
import { linesFrom } from '../../../core/lineRanges.ts';
import type { Queued } from '../../../core/review.ts';
import { ResizePanel } from '../../../kit/controls/resizer.ts';
import { ActionMenu } from '../../ActionMenu.ts';
import { DiffView } from '../../DiffView/DiffView.ts';
import { FocusDiff } from '../browser.ts';
import { ReviewMessage } from '../definition.ts';
import { ReadAgain, ReadReview, SaveMarks, SearchText, UseVersion } from '../host.ts';
import { ReviewViewNoDeps } from '../ReviewView.ts';

type FourStory = Effect.Success<ReturnType<typeof startWithFour>>;

/** Marks the only line of a file with Space. */
const markWithSpace = (story: FourStory, index: number) => {
  const sent = [{ index, lines: linesFrom([], [1]), viewed: true }];

  story.send(ReviewMessage.MarkedLines({ picked: sent, viewed: true, go: true }));
  story.expectExact(SaveMarks.make({ marks: sent }));
  story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: sent }));
};

const finish = (story: FourStory, index: number) => {
  story.send(ReviewMessage.ClickedFile({ index }));
  markWithSpace(story, index);
};

it.effect('Space marks the current file and goes to the next one not viewed, around the end', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    const save = (index: number, viewed: boolean) => {
      const sent = [{ index, viewed }];
      const command = SaveMarks.make({ marks: sent });

      story.expectExact(command).resolve(command, ReviewMessage.SavedMarks({ marks: sent }));
    };

    const folders = { review: mixed, comments: { shown: [] }, marks: { ...marks, viewed: [0] } };

    story.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({ ...folders, repositories: [], choices: choices('folder') }),
    );

    // The tree lists 2, 1 and 0.
    story.send(ReviewMessage.ClickedFile({ index: 1 })).send(press(1));
    save(1, true);
    expect(story.model).toMatchObject({ viewed: [0, 1], selected: 2, act: 'visit', target: 2 });

    story.send(press(2));
    save(2, true);
    expect(story.model).toMatchObject({ viewed: [0, 1, 2], listed: [], selected: 2 });

    story.send(ReviewMessage.ClickedFile({ index: 2 })).send(press(2));
    save(2, false);
    expect(story.model).toMatchObject({ viewed: [0, 1], listed: [2], visiting: undefined });
  }),
);

it.effect('the menu of a file makes the next one current without going to it', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.childEmit(ActionMenu, '0', { _tag: 'ToggledViewed', index: 0 });
    scene.expectExact(saveMark(0, true));
    scene.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 0, viewed: true }] }));
    scene.expect(HtmlLocator.role('heading', { name: 'pnpm-lock.yaml, Added' })).toExist();
    scene.expect(Locator.text('1 of 2 viewed')).toExist();

    scene.childEmit(ActionMenu, '0', { _tag: 'ToggledViewed', index: 1 });
    scene.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 1, viewed: true }] }));
    scene.expect(Locator.text('All 2 viewed')).toExist();
  }),
);

it.effect('Space marks nothing while no file is listed', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, loaded).send(ReviewMessage.TypedQuery({ query: 'nothing' }));
    story.send(press(0));
    expect(story.model).toMatchObject({ viewed: [] });
  }),
);

it.effect('a filter leaves the count alone, and Space stays among the files listed', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({
        comments: { shown: [] },
        repositories: [],
        review: mixed,
        marks,
        choices: choices('kind'),
      }),
    );

    story.send(ReviewMessage.TypedQuery({ query: 'src' }));
    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    story.send(press(1));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 1, viewed: true }] }));
    expect(story.model).toMatchObject({ viewed: [1], listed: [0, 1], selected: 0 });
  }),
);

it.effect('viewed files start closed, and one that changed since starts open and says so', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const known = { viewed: [0], parts: [], changed: [1], queue: [], cleared: [] };

    story.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({
        comments: { shown: [] },
        repositories: [],
        review,
        marks: known,
        choices: choices('kind'),
      }),
    );

    expect(story.model).toMatchObject({ closed: [0], changed: [1] });
    story.send(ReviewMessage.ToggledViewed({ index: 1 }));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 1, viewed: true }] }));
    expect(story.model).toMatchObject({ viewed: [0, 1], changed: [] });
  }),
);

it.effect('lines show what is left, and the last ones finish the file', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const known = { viewed: [], parts: [{ index: 0, lines: linesFrom([], [2]), left: 1 }] };
    const rest = { index: 0, lines: linesFrom([1], []) };
    const sent = [{ ...rest, viewed: true }];

    scene.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({
        comments: { shown: [] },
        repositories: [],
        review,
        marks: { ...known, changed: [], queue: [], cleared: [] },
        choices: choices('kind'),
      }),
    );

    scene.expectMount(ResizePanel({})).expect(Locator.text('0 of 2 viewed')).toExist();
    scene.childEmit(DiffView, { _tag: 'MarkedLines', picked: [rest], viewed: true, go: true });

    scene.expectExact(SaveMarks.make({ marks: sent }));
    scene.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: sent }));
    scene.expect(Locator.text('1 of 2 viewed')).toExist();
    scene.expect(HtmlLocator.role('heading', { name: 'one.ts, Modified' })).toExist();

    scene.childEmit(DiffView, { _tag: 'SkippedFile', index: 0 });
    scene.expect(HtmlLocator.role('heading', { name: 'pnpm-lock.yaml, Added' })).toExist();
  }),
);

it.effect('a file that Space finished stays in its place until the review goes on', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    finish(story, 1);
    expect(story.model).toMatchObject({ viewed: [1], listed: [0, 1, 2, 3], selected: 1 });

    story.send(ReviewMessage.SkippedFile({ index: 1 }));
    expect(story.model).toMatchObject({ listed: [0, 2, 3], selected: 2, act: 'visit' });

    finish(story, 2);
    finish(story, 3);
    finish(story, 0);
    story.send(ReviewMessage.SkippedFile({ index: 0 }));
    expect(story.model).toMatchObject({ viewed: [1, 2, 3, 0], listed: [] });
  }),
);

const others = [
  ['the next file', ReviewMessage.PressedNextFile(), 2],
  ['the previous file', ReviewMessage.PressedPreviousFile(), 0],
  ['a click in the list', ReviewMessage.ClickedFile({ index: 3 }), 3],
] as const;

it.effect.each(others)('a finished file leaves the diff with %s', ([, message, selected]) =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    finish(story, 1);
    story.send(message);
    expect(story.model).toMatchObject({ listed: [0, 2, 3], selected, finishing: undefined });

    // The diff can still say that the pause is over.
    story.send(ReviewMessage.SkippedFile({ index: 1 }));
    expect(story.model).toMatchObject({ selected });
  }),
);

it.effect('a scroll to another file leaves a finished one in place, and both go together', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    finish(story, 1);
    story.send(ReviewMessage.ViewedFile({ index: 2 }));
    expect(story.model).toMatchObject({ listed: [0, 1, 2, 3], selected: 2 });

    const sent = [{ index: 2, lines: linesFrom([], [1]), viewed: true }];

    story.send(ReviewMessage.MarkedLines({ picked: sent, viewed: true, go: true }));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: sent }));
    story.send(ReviewMessage.SkippedFile({ index: 2 }));
    expect(story.model).toMatchObject({ viewed: [1, 2], listed: [0, 3], selected: 3 });
  }),
);

it.effect('M after a click in the next file takes both files away in one step', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    finish(story, 0);
    story.send(ReviewMessage.ViewedFile({ index: 1 }));
    story.send(ReviewMessage.PickedViewed());
    expect(story.model).toMatchObject({ act: 'file', listed: [0, 1, 2, 3], selected: 1 });
    pressSpace(story, 1);
    expect(story.model).toMatchObject({ viewed: [0, 1], listed: [2, 3], selected: 2 });
  }),
);

it.effect('clearing a search by name does not leave a finished file alone in the diff', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.TypedQuery({ query: 'one' }));
    finish(story, 2);
    story.send(ReviewMessage.ClearedSearch());
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());

    expect(story.model).toMatchObject({
      listed: [0, 1, 3],
      visiting: undefined,
      pinned: undefined,
    });
  }),
);

it.effect('nothing takes a finished file out of the queue by hand, or clears it', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    for (const index of [1, 3]) {
      move(story, ReviewMessage.ToggledReview({ index }));
    }

    finish(story, 1);
    story.send(ReviewMessage.ToggledReview({ index: 1 }));
    story.send(ReviewMessage.PutOff({ index: 1 }));
    expect(story.model).toMatchObject({ viewed: [1], waiting: [1, 3], selected: 1 });

    finish(story, 0);
    move(story, ReviewMessage.PickedClear());
    expect(story.model).toMatchObject({ viewed: [1, 0], cleared: [{ index: 2 }] });
  }),
);

it.effect('R leaves a finished file alone when it moves several', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    for (const index of [1, 3]) {
      move(story, ReviewMessage.ToggledReview({ index }));
    }

    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    story.send(ReviewMessage.ToggledFiles({ files: [3] }));
    markWithSpace(story, 1);
    expect(story.model).toMatchObject({ viewed: [1], waiting: [1, 3], selection: [1, 3] });
    move(story, ReviewMessage.ToggledReview({}));
    expect(story.model).toMatchObject({ viewed: [1], queue: [] });
  }),
);

it.effect('M keeps a finished file that a filter leaves out', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('src/a.ts');

    story.send(ReviewMessage.PickedFile({ index: 0 }));
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    markWithSpace(story, 0);
    move(story, ReviewMessage.TurnedFile({ index: 0 }));
    expect(story.model).toMatchObject({ viewed: [], listed: [0, 1, 2], selected: 0 });
  }),
);

it.effect('new changes let a finished file go that a filter leaves out', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('src/a.ts');
    const [file] = mixed.files;

    story.send(ReviewMessage.PickedFile({ index: 0 }));
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    markWithSpace(story, 0);
    story.send(ReviewMessage.RequestedLoad());

    story.resolve(
      ReadAgain,
      ReviewMessage.LoadedAgain({
        version: 1,
        // The first one is new, so the others get other numbers.
        review: { ...mixed, files: [{ ...file!, path: 'src/0.ts' }, ...mixed.files] },
        marks: { ...marks, viewed: [1] },
        comments: { shown: [] },
      }),
    );

    story.resolve(UseVersion, ReviewMessage.UsedVersion());
    expect(story.model).toMatchObject({ viewed: [1], pinned: undefined, visiting: undefined });
  }),
);

it.effect(
  'a comment on another file than the finished one searches the text again in the new order',
  () =>
    Effect.gen(function* () {
      const story = yield* startWithFour();

      story.send(ReviewMessage.TypedText({ text: 'retry' }));
      story.resolve(SearchText, answer('retry', []));
      finish(story, 0);
      story.send(ReviewMessage.PressedFileComment({ index: 1 }));

      story.expectExact(
        SearchText.make({ query: 'retry', files: [1, 2, 3, 0], hidden: [], opened: [], quiet: [] }),
      );

      story.resolve(SearchText, answer('retry', []));
    }),
);

/** Marks one line of the first two files, which leaves lines in the second. */
const finishFirst = Effect.fn('finishFirst')(function* (
  queue: readonly (typeof Queued.Type)[] = [],
) {
  const story = yield* Story.make(ReviewViewNoDeps, {});
  const files = four.files.map((file, index) => ({ ...file, additions: index + 1 }));

  story.resolve(
    ReadReview,
    ReviewMessage.LoadedReview({
      comments: { shown: [] },
      repositories: [],
      review: { ...four, files },
      marks: { ...marks, queue },
      choices: choices('folder'),
    }),
  );

  const sent = [0, 1].map((index) => ({ index, lines: linesFrom([], [1]), viewed: true }));

  story.send(ReviewMessage.MarkedLines({ picked: sent, viewed: true, go: true }));
  story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: sent }));

  return story;
});

it.effect('a selection keeps a file that it finished while another one is left', () =>
  Effect.gen(function* () {
    const story = yield* finishFirst();

    expect(story.model).toMatchObject({ viewed: [0], finishing: { files: [0] }, selected: 0 });
    story.send(ReviewMessage.SkippedFile({ index: 0 }));
    expect(story.model).toMatchObject({ listed: [1, 2, 3], selected: 1 });
  }),
);

it.effect('goes on in the queue from there when the finished file was in it', () =>
  Effect.gen(function* () {
    const story = yield* finishFirst([
      { index: 0, off: false },
      { index: 3, off: false },
    ]);

    story.send(ReviewMessage.SkippedFile({ index: 0 }));
    expect(story.model).toMatchObject({ waiting: [3], selected: 3 });
  }),
);

it.effect('M takes the mark of a file back that Space just finished', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    finish(story, 1);
    story.send(press(1));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 1, viewed: false }] }));
    story.send(ReviewMessage.SkippedFile({ index: 1 }));
    expect(story.model).toMatchObject({ viewed: [], listed: [0, 1, 2, 3], finishing: undefined });
  }),
);

it.effect('a filter lets a file go that Space just finished', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    finish(story, 1);
    story.send(ReviewMessage.TypedOnly({ patterns: '*.ts' }));
    expect(story.model).toMatchObject({ listed: [0, 2, 3], finishing: undefined });
  }),
);

it.effect('a file from the queue goes on in the queue once the reader has seen it finished', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    for (const index of [1, 3]) {
      move(story, ReviewMessage.ToggledReview({ index }));
    }

    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    finish(story, 1);
    expect(story.model).toMatchObject({ waiting: [1, 3], selected: 1 });

    story.send(ReviewMessage.SkippedFile({ index: 1 }));
    expect(story.model).toMatchObject({ waiting: [3], selected: 3 });
  }),
);

it.effect('the last lines of a file beside the diff move the diff only from that same file', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    const mark = (index: number) => {
      const picked = [{ index, lines: linesFrom([], [1]) }];

      story.send(ReviewMessage.MarkedLines({ picked, viewed: true, go: false, aside: true }));
      story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index, viewed: true }] }));
    };

    story.send(ReviewMessage.ClickedFile({ index: 0 }));
    mark(2);
    expect(story.model).toMatchObject({ viewed: [2], selected: 0 });

    mark(0);
    expect(story.model).toMatchObject({ viewed: [2, 0], selected: 1 });
  }),
);

it.effect('saves the order of the files that changed when the reader begins one of them', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const files = four.files.map((file) => ({ ...file, additions: 2 }));
    const queue = [1, 2, 3].map((index) => ({ index, off: index === 3 }));

    story.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({
        comments: { shown: [] },
        repositories: [],
        review: { ...four, files },
        marks: { ...marks, changed: [0, 1, 2], queue },
        choices: choices('folder'),
      }),
    );

    const mark = (
      index: number,
      places?: readonly (ReturnType<typeof place> & { following?: true })[],
    ) => {
      const sent = [{ index, lines: linesFrom([], [1]), viewed: true }];

      story.send(ReviewMessage.MarkedLines({ picked: sent, viewed: true, go: true }));
      story.expectExact(SaveMarks.make({ marks: sent, ...(places ? { places } : {}) }));
      story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: sent }));
    };

    // A load puts the others that changed before this one anyway.
    mark(2);
    mark(1, [place(1), { ...place(2), following: true }, { ...place(3, true), following: true }]);
    mark(0);
    expect(story.model).toMatchObject({ waiting: [1, 2, 3] });
  }),
);

const failure = (index: number, viewed: boolean) =>
  ReviewMessage.FailedMarks({ marks: [{ index, viewed }], message: 'Disk full' });

it.effect('says when a mark is not saved, and sends it again as it is now', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const alert = HtmlLocator.role('alert');

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.childEmit(ActionMenu, '0', { _tag: 'ToggledViewed', index: 0 });
    scene.resolve(SaveMarks, failure(0, true)).expect(alert).toHaveText('Disk full');
    scene.expect(Locator.text('1 of 2 viewed')).toExist();

    scene.childEmit(ActionMenu, '0', { _tag: 'ToggledViewed', index: 1 });

    const both = [
      { index: 0, viewed: true },
      { index: 1, viewed: true },
    ];

    scene.expectExact(SaveMarks.make({ marks: both }));

    scene
      .resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: both }))
      .expect(alert)
      .toBeAbsent();
  }),
);

it.effect('says what is wrong with the saved marks beside other problems', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    const damaged = ReviewMessage.LoadedReview({
      comments: { shown: [] },
      repositories: [],
      review,
      marks: { ...marks, problem: 'Damaged marks' },
      choices: choices('kind'),
      problem: 'Damaged choices',
    });

    scene.resolve(ReadReview, damaged).expectMount(ResizePanel({}));
    scene.expect(HtmlLocator.role('alert')).toHaveCount(2);
  }),
);

it.effect('leaves marking from the command menu to the diff, which knows what is on screen', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({
        comments: { shown: [] },
        repositories: [],
        review: mixed,
        marks,
        choices: choices('folder'),
      }),
    );

    // The diff saw another file as the current one.
    story.send(press(0));
    expect(story.model).toMatchObject({ viewed: [] });

    story.send(ReviewMessage.PickedViewed());
    expect(story.model).toMatchObject({ viewed: [], act: 'file' });

    story.send(ReviewMessage.PickedLines());
    expect(story.model).toMatchObject({ viewed: [], parts: [], act: 'part' });
  }),
);
