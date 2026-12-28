import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlScene, HtmlLocator } from 'effect/ui/html/testing';
import { Locator, Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { choices as defaultChoices, move } from '../../../tests/reviewStories.ts';
import { linesFrom } from '../../core/lineRanges.ts';
import type { FoundChanges, Marks, Review } from '../../core/review.ts';
import { ResizePanel } from '../../kit/controls/resizer.ts';
import { closedBeside } from '../beside/beside.ts';
import { hotkey, reloadKey } from '../commands.ts';
import { DiffView } from '../DiffView/DiffView.ts';
import { unaskedT3 } from '../settingsDialog/drawT3.ts';
import { EnterBeside, EnterStart, FocusDiff, WaitForDeleted, WaitForNotice } from './browser.ts';
import { ReviewMessage } from './definition.ts';
import { ReadAgain, ReadReview, SaveComments, SaveMarks, SearchText, UseVersion } from './host.ts';
import { ReviewViewNoDeps } from './ReviewView.ts';

const reviewOf = (paths: readonly string[], branch = 'topic'): typeof Review.Type => ({
  id: 'loaded',
  folder: '/work',
  repository: '/work/.git',
  branch,
  base: 'main',
  files: paths.map((path, index) => ({
    path,
    status: 'M',
    first: index,
    pages: [1],
    group: 'code',
    additions: 1,
    deletions: 0,
  })),
});

const choices = { ...defaultChoices('folder'), commentKey: 'enter' as const };

const noMarks: typeof Marks.Type = {
  viewed: [],
  parts: [],
  changed: [],
  queue: [],
  cleared: [],
};

const first = (marks = noMarks) =>
  ReviewMessage.LoadedReview({
    repositories: [],
    review: reviewOf(['a.ts', 'b.ts', 'c.ts']),
    marks,
    comments: { shown: [] },
    choices,
  });

const again = (paths: readonly string[], marks = noMarks, version = 1) =>
  ReviewMessage.LoadedAgain({ version, review: reviewOf(paths), marks, comments: { shown: [] } });

const readingMarks = (version: number) =>
  ReadAgain.make({ version, folder: '/work', previous: { id: 'loaded', files: [0] } });

const start = Effect.fn('start')(function* (marks: typeof Marks.Type = noMarks) {
  const story = yield* Story.make(ReviewViewNoDeps, {});

  story.resolve(ReadReview, first(marks));

  return story;
});

const [{ ctrl = false, meta = false } = {}] = hotkey(reloadKey, undefined);
const load = { key: 'r', ctrl, meta, modal: true, editable: true };

const used = ReviewMessage.UsedVersion();
/** Every file, as in the first version. */
const all = ['a.ts', 'b.ts', 'c.ts'];
const requested = ReviewMessage.RequestedLoad();

it.effect('follows every file to its new place', () =>
  Effect.gen(function* () {
    const story = yield* start();

    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    story.send(ReviewMessage.ToggledFiles({ files: [2] }));
    story.send(ReviewMessage.ChangedClosed({ closed: [0] }));
    story.send(requested);
    expect(story.model).toMatchObject({ selected: 1, reached: 'Loading changes…' });

    story
      .expectExact(ReadAgain.make({ version: 1, folder: '/work' }))
      .resolve(ReadAgain, again(['0.ts', 'a.ts', 'b.ts', 'c.ts']))
      .expectExact(UseVersion.make({ version: 1 }))
      .resolve(UseVersion, used);

    expect(story.model).toMatchObject({
      version: 1,
      load: { step: 'none' },
      selected: 2,
      selection: [2, 3],
      closed: [1],
      reached: 'Loaded changes',
      gone: undefined,
    });
  }),
);

it.effect('opens a viewed file that changed, and leaves the other closed files closed', () =>
  Effect.gen(function* () {
    const story = yield* start({ ...noMarks, viewed: [0, 1] });

    expect(story.model).toMatchObject({ closed: [0, 1] });
    story.send(ReviewMessage.ChangedClosed({ closed: [0, 1, 2] })).send(requested);

    story
      .resolve(ReadAgain, again(all, { ...noMarks, viewed: [0], changed: [1] }))
      .resolve(UseVersion, used);

    expect(story.model).toMatchObject({ viewed: [0], changed: [1], closed: [0, 2] });
  }),
);

it.effect('goes on to the next file when the one on screen is gone, and says so once', () =>
  Effect.gen(function* () {
    const story = yield* start();

    story.send(ReviewMessage.ClickedFile({ index: 1 })).send(requested);
    story.resolve(ReadAgain, again(['a.ts', 'c.ts'])).resolve(UseVersion, used);

    const said = 'b.ts is no longer in the diff.';

    expect(story.model).toMatchObject({ selected: 1, gone: said, reached: said });
    story.resolve(WaitForNotice, ReviewMessage.CompletedNotice());
    expect(story.model).toMatchObject({ gone: undefined });
  }),
);

it.effect('goes on to the next file when the only selected one is gone', () =>
  Effect.gen(function* () {
    const story = yield* start();

    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    story.send(ReviewMessage.ToggledFiles({ files: [1] }));
    expect(story.model).toMatchObject({ selected: 1, selection: [1], listed: [1] });
    story.send(requested);

    story
      .resolve(ReadAgain, again(['0.ts', 'a.ts', 'c.ts']))
      .resolve(UseVersion, used)
      .resolve(WaitForNotice, ReviewMessage.CompletedNotice());

    expect(story.model).toMatchObject({ selected: 2, target: 2, selection: [], listed: [0, 1, 2] });
  }),
);

it.effect.each([
  { how: 'went to', message: ReviewMessage.ClickedFile({ index: 1 }), visiting: 1 },
  { how: 'selected', message: ReviewMessage.PickedOnly({ index: 1 }), visiting: undefined },
])('goes on to the next file when the done one that the reader $how is gone', (alone) =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const review = reviewOf(['a.ts', 'b.ts', 'c.ts', 'd.ts']);

    story.resolve(ReadReview, { ...first({ ...noMarks, viewed: [1] }), review });
    story.send(alone.message);
    expect(story.model).toMatchObject({ selected: 1, visiting: alone.visiting, listed: [1] });
    story.send(requested);

    story
      .resolve(ReadAgain, again(['0.ts', 'a.ts', 'c.ts', 'd.ts']))
      .resolve(UseVersion, used)
      .resolve(WaitForNotice, ReviewMessage.CompletedNotice());

    expect(story.model).toMatchObject({ selected: 2, target: 2, listed: [0, 1, 2, 3] });
  }),
);

it.effect('starts another branch from the top with its own marks', () =>
  Effect.gen(function* () {
    const story = yield* start({ ...noMarks, viewed: [0] });
    const other = reviewOf(['a.ts', 'b.ts', 'c.ts'], 'other');

    story.send(ReviewMessage.ClickedFile({ index: 2 })).send(requested);

    story
      .resolve(
        ReadAgain,
        ReviewMessage.LoadedAgain({
          version: 1,
          review: other,
          marks: noMarks,
          comments: { shown: [] },
        }),
      )
      .resolve(UseVersion, used)
      .resolve(FocusDiff, ReviewMessage.FocusedDiff());

    expect(story.model).toMatchObject({
      review: { branch: 'other' },
      version: 1,
      selected: 0,
      selection: [],
      viewed: [],
      closed: [],
    });
  }),
);

it.effect('keeps the review when a load fails, and can load after that', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const alert = HtmlLocator.role('alert');

    scene.resolve(ReadReview, first()).expectMount(ResizePanel({}));
    scene.fireDocument('keydown', load).expectHandled();
    scene.resolve(ReadAgain, ReviewMessage.FailedLoad({ version: 1, message: 'No base' }));
    scene.expect(alert).toHaveText('No base');
    scene.expect(HtmlLocator.role('heading', { name: 'a.ts, Modified' })).toExist();

    scene.fireDocument('keydown', { key: 'r', editable: true }).expectIgnored();
    scene.fireDocument('keydown', { key: 'r' }).expectHandled();
    scene.expect(alert).toBeAbsent();
    scene.expectExact(ReadAgain.make({ version: 2, folder: '/work' }));
    scene.resolve(ReadAgain, again(['b.ts'], noMarks, 2)).resolve(UseVersion, used);
    scene.resolve(WaitForNotice, ReviewMessage.CompletedNotice());
    scene.expect(HtmlLocator.role('heading', { name: 'b.ts, Modified' })).toExist();
  }),
);

it.effect('loads once at a time', () =>
  Effect.gen(function* () {
    const story = yield* start();

    story.send(requested).keepPending(ReadAgain).send(requested);
    story.expectExact(ReadAgain.make({ version: 1, folder: '/work' }));
    story.resolve(ReadAgain, again(all)).resolve(UseVersion, used);
  }),
);

it.effect('waits for a mark that is being saved, so that the load has it', () =>
  Effect.gen(function* () {
    const story = yield* start();
    const marks = [{ index: 0, viewed: true }];
    const save = SaveMarks.make({ marks });

    story.send(ReviewMessage.ToggledViewed({ index: 0 }));
    story.keepPending(SaveMarks).send(requested).expectExact(save);
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks }));

    story.expectExact(readingMarks(1));

    story.resolve(ReadAgain, again(all)).resolve(UseVersion, used);
  }),
);

it.effect('reads again when a mark is made during a load', () =>
  Effect.gen(function* () {
    const story = yield* start();
    const marks = [{ index: 0, viewed: true }];

    story
      .send(requested)
      .keepPending(ReadAgain)
      .send(ReviewMessage.ToggledViewed({ index: 0 }));

    story.resolve(ReadAgain, again(['late.ts']));
    expect(story.model).toMatchObject({ version: 0, viewed: [0] });

    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks }));

    story.expectExact(readingMarks(2));

    story.resolve(ReadAgain, again(all, { ...noMarks, viewed: [0] }, 2)).resolve(UseVersion, used);

    expect(story.model).toMatchObject({ version: 2, viewed: [0] });
  }),
);

it.effect('does not load over a mark that cannot be saved', () =>
  Effect.gen(function* () {
    const story = yield* start();
    const marks = [{ index: 0, viewed: true }];
    const failed = ReviewMessage.FailedMarks({ marks, message: 'Disk full' });

    story.send(ReviewMessage.ToggledViewed({ index: 0 }));
    story.keepPending(SaveMarks).send(requested);
    story.resolve(SaveMarks, failed);
    expect(story.model).toMatchObject({ version: 0, load: { step: 'none' }, unsavedMarks: marks });
    expect(story.model).toHaveProperty('loadProblem', expect.stringContaining('marks'));

    // Without the notice, a load tries to save it again first.
    story.send(ReviewMessage.ClosedLoadProblem());
    story.send(requested).expectExact(SaveMarks.make({ marks }));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks }));
    story.resolve(ReadAgain, again(all)).resolve(UseVersion, used);
  }),
);

it.effect('loads without a mark that cannot be saved when asked again', () =>
  Effect.gen(function* () {
    const story = yield* start();
    const marks = [{ index: 0, viewed: true }];

    story.send(ReviewMessage.ToggledViewed({ index: 0 }));
    story.keepPending(SaveMarks).send(requested);
    story.resolve(SaveMarks, ReviewMessage.FailedMarks({ marks, message: 'Disk full' }));

    story.send(requested).expectExact(readingMarks(1));

    // Without newer changes, the mark is still on screen and still not saved.
    story.resolve(ReadAgain, ReviewMessage.FailedLoad({ version: 1, message: 'No base' }));
    expect(story.model).toMatchObject({ viewed: [0], unsavedMarks: marks });

    story.send(requested).expectExact(SaveMarks.make({ marks }));
    story.resolve(SaveMarks, ReviewMessage.FailedMarks({ marks, message: 'Disk full' }));

    story
      .send(requested)
      .resolve(ReadAgain, again(all, noMarks, 2))
      .resolve(UseVersion, used);

    expect(story.model).toMatchObject({ version: 2, viewed: [], unsavedMarks: [] });
  }),
);

/** Files with three added lines each, by the version of their diff. */
const versionsOf = (versions: Readonly<Record<string, string>>): typeof Review.Type => {
  const read = reviewOf(Object.keys(versions));

  const files = read.files.map((file) =>
    Object.assign(file, { additions: 3, version: versions[file.path] ?? '' }),
  );

  return { ...read, files };
};

it.effect('keeps the lines that V replaced, until their file changes', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const lines = linesFrom([], [2]);
    const parts = [0, 1].map((index) => ({ index, lines, left: 2 }));
    const before = versionsOf({ 'a.ts': 'a1', 'b.ts': 'b1', 'c.ts': 'c1' });
    const after = versionsOf({ '0.ts': 'new', 'a.ts': 'a1', 'b.ts': 'b2', 'c.ts': 'c1' });

    story.resolve(ReadReview, { ...first({ ...noMarks, parts }), review: before });

    const turn = (index: number) => {
      story.send(ReviewMessage.ToggledViewed({ index }));
      story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [] }));
    };

    turn(0);
    turn(1);

    story
      .send(requested)
      .resolve(
        ReadAgain,
        ReviewMessage.LoadedAgain({
          version: 1,
          review: after,
          marks: { ...noMarks, viewed: [1, 2] },
          comments: { shown: [] },
        }),
      )
      .resolve(UseVersion, used);

    turn(1);
    turn(2);
    expect(story.model).toMatchObject({ viewed: [], parts: [{ index: 1, lines, left: 2 }] });
  }),
);

it.effect('keeps the queue and Done in order, with every file at its new place', () =>
  Effect.gen(function* () {
    const queue = [{ index: 2, off: false }];
    const story = yield* start({ ...noMarks, queue, cleared: [{ index: 0, changed: false }] });

    story.send(ReviewMessage.ClickedFile({ index: 1 })).send(requested);

    story
      .resolve(
        ReadAgain,
        again(['0.ts', ...all], {
          ...noMarks,
          queue: [{ index: 3, off: false }],
          cleared: [{ index: 1, changed: true }],
        }),
      )
      .resolve(UseVersion, used);

    expect(story.model).toMatchObject({
      selected: 2,
      listed: [3, 0, 1, 2],
      waiting: [3],
      sections: [{ files: [3] }, { files: [0, 1, 2] }, { files: [] }],
    });
  }),
);

it.effect('goes on to the next file when the one on screen is done in the newer version', () =>
  Effect.gen(function* () {
    const story = yield* start();

    story.send(ReviewMessage.ClickedFile({ index: 1 })).send(requested);

    story.resolve(ReadAgain, again(all, { ...noMarks, viewed: [1] })).resolve(UseVersion, used);

    expect(story.model).toMatchObject({ selected: 2, listed: [0, 2], gone: undefined });
  }),
);

it.effect('saves a move that failed before, so that the load has it', () =>
  Effect.gen(function* () {
    const story = yield* start();
    const places = [{ index: 1, place: 'review' as const, off: false }];
    const save = SaveMarks.make({ marks: [], places });

    story.send(ReviewMessage.ToggledReview({ index: 1 })).expectExact(save);

    story.resolve(
      SaveMarks,
      ReviewMessage.FailedMarks({ marks: [], places, message: 'Disk full' }),
    );

    story.send(requested).expectExact(save);
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [], places }));
    story.resolve(ReadAgain, again(all)).resolve(UseVersion, used);

    expect(story.model).toMatchObject({ version: 1, unsavedPlaces: [], marksProblem: undefined });
  }),
);

it.effect('no longer offers to undo a clear from before the load', () =>
  Effect.gen(function* () {
    const story = yield* start();

    move(story, ReviewMessage.PickedClear());

    expect(story.model).toMatchObject({ undoable: [0, 1, 2] });
    const cleared = all.map((_, index) => ({ index, changed: false }));

    const loaded = again(all, { ...noMarks, cleared });
    story.send(requested).resolve(ReadAgain, loaded).resolve(UseVersion, used);

    expect(story.model).toMatchObject({ undoable: [] });

    move(story, ReviewMessage.PickedUndo());

    expect(story.model).toMatchObject({ cleared: [] });
  }),
);

const written = (index: number, text: string) => ({
  kind: 'lines' as const,
  id: 'one',
  index,
  text,
  lines: { old: [], new: [[3, 3] as const] },
  under: 'new' as const,
});

it.effect('waits for a comment that is being saved, also when the reader types during a load', () =>
  Effect.gen(function* () {
    const story = yield* start();

    const type = (text: string) =>
      story.send(ReviewMessage.ChangedComment({ comment: written(1, text) }));

    type('Why').keepPending(SaveComments).send(requested);
    story.expectExact(SaveComments.make({ comments: [written(1, 'Why')] }));
    story.resolve(SaveComments, ReviewMessage.SavedComments({ saved: [] }));
    story.expectExact(ReadAgain.make({ version: 1, folder: '/work' })).keepPending(ReadAgain);

    type('Why not').resolve(ReadAgain, again(all));
    expect(story.model).toMatchObject({ version: 0, comments: [{ text: 'Why not' }] });
    story.resolve(SaveComments, ReviewMessage.SavedComments({ saved: [] }));
    story.expectExact(ReadAgain.make({ version: 2, folder: '/work' }));

    story
      .resolve(
        ReadAgain,
        ReviewMessage.LoadedAgain({
          version: 2,
          review: reviewOf(['0.ts', ...all]),
          marks: noMarks,
          comments: { shown: [written(2, 'Why not')] },
        }),
      )
      .resolve(UseVersion, used);

    expect(story.model).toMatchObject({ comments: [{ index: 2, text: 'Why not' }] });
  }),
);

it.effect.each([
  ['the diff', ReviewMessage.PressedComment()],
  ['the area beside it', ReviewMessage.PressedCommentBeside()],
] as const)('reads again when the reader starts a comment in %s during a load', ([, pressed]) =>
  Effect.gen(function* () {
    const story = yield* start();

    story.send(ReviewMessage.OpenedBeside({ index: 1 }));
    story.resolve(EnterBeside, ReviewMessage.MovedFocus());
    story.send(requested).keepPending(ReadAgain).send(pressed);
    // The first answer was already on its way, and would take the new box away.
    story.send(again(all));
    expect(story.model).toMatchObject({ version: 0 });

    story.resolve(ReadAgain, again(all, noMarks, 2)).resolve(UseVersion, used);
    expect(story.model).toMatchObject({ version: 2, load: { step: 'none' } });
  }),
);

it.effect('reads again when the button in the diff starts a comment during a load', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(ReadReview, first()).expectMount(ResizePanel({}));
    scene.fireDocument('keydown', load).expectHandled();
    scene.expectExact(ReadAgain.make({ version: 1, folder: '/work' })).keepPending(ReadAgain);
    scene.childEmit(DiffView, { _tag: 'PressedComment' });
    scene.resolve(ReadAgain, again(all, noMarks, 2)).resolve(UseVersion, used);
  }),
);

it.effect('keeps a comment that could not be saved, for the next save', () =>
  Effect.gen(function* () {
    const story = yield* start();
    const comments = [written(1, 'Why')];

    story.send(ReviewMessage.ChangedComment({ comment: written(1, 'Why') }));
    story.keepPending(SaveComments).send(requested);
    story.resolve(SaveComments, ReviewMessage.FailedComments({ comments, message: 'Disk full' }));
    expect(story.model).toMatchObject({ version: 0, load: { step: 'none' } });

    story
      .send(requested)
      .resolve(ReadAgain, again(['0.ts', ...all]))
      .resolve(UseVersion, used);

    expect(story.model).toMatchObject({
      version: 1,
      comments: [{ index: 2, text: 'Why' }],
      unsavedComments: [{ index: 2, text: 'Why' }],
      commentsProblem: 'Disk full',
    });
  }),
);

it.effect('brings a deleted comment back at the line where its code is now', () =>
  Effect.gen(function* () {
    const story = yield* start();
    const moved = { ...written(2, 'Why'), lines: { old: [], new: [[4, 4]] as const } };
    const comments = { shown: [], unsaved: [{ ...moved, text: '' }] };

    story.send(ReviewMessage.ChangedComment({ comment: written(1, 'Why') }));
    story.resolve(SaveComments, ReviewMessage.SavedComments({ saved: [] }));
    story.send(ReviewMessage.DroppedComment({ comment: written(1, 'Why') }));
    story.resolve(SaveComments, ReviewMessage.SavedComments({ saved: [] }));
    // The hotkey reaches it after the message.
    story.resolve(WaitForDeleted, ReviewMessage.PassedDeleted());
    story.send(requested);

    story
      .resolve(
        ReadAgain,
        ReviewMessage.LoadedAgain({
          version: 1,
          review: reviewOf(['0.ts', ...all]),
          marks: noMarks,
          comments,
        }),
      )
      .resolve(UseVersion, used);

    story.send(ReviewMessage.PickedUndo());
    expect(story.model).toMatchObject({ comments: [moved] });
    story.resolve(SaveComments, ReviewMessage.SavedComments({ saved: [] }));
  }),
);

const foundLine = (file: number, line: number, text: string) => ({
  file,
  line,
  kind: 'unchanged' as const,
  count: 1,
  starts: [0],
  excerpt: ['', text, ''] as const,
});

it.effect('searches again and stays at the match that has the same text', () =>
  Effect.gen(function* () {
    const story = yield* start();

    const answer = (lines: readonly ReturnType<typeof foundLine>[]) =>
      ReviewMessage.FoundText({ query: 'retry', found: { lines, more: false, hidden: 0 } });

    story.send(ReviewMessage.TypedText({ text: 'retry' }));
    story.resolve(SearchText, answer([foundLine(0, 3, 'retry one'), foundLine(1, 5, 'retry two')]));
    story.send(ReviewMessage.ClickedMatch({ row: 1 }));
    expect(story.model).toMatchObject({ at: 1, atMatch: true });

    story.send(requested).resolve(ReadAgain, again(['0.ts', 'a.ts', 'b.ts', 'c.ts']));

    story
      .resolve(UseVersion, used)
      .resolve(
        SearchText,
        answer([
          foundLine(0, 1, 'retry zero'),
          foundLine(1, 3, 'retry one'),
          foundLine(2, 5, 'retry new'),
          foundLine(2, 9, 'retry two'),
        ]),
      );

    expect(story.model).toMatchObject({ at: 3, atMatch: true, text: 'retry' });
  }),
);

it.effect('reads the review again after it could not be read at all', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story
      .resolve(ReadReview, ReviewMessage.FoundNothing({ reviews: [], now: 0, problem: 'No base' }))
      .resolve(EnterStart, ReviewMessage.MovedFocus())
      .send(requested);

    expect(story.model).toEqual({ state: 'loading' });
    story.resolve(ReadReview, first());
    expect(story.model).toMatchObject({ state: 'ready' });
  }),
);

const lookedAgain = (found: FoundChanges, version = 0) =>
  ReviewMessage.LookedAgain({ version, found });

const loadButton = HtmlLocator.role('button', { name: /^Load changes/u });

it.effect('says how many files changed, and nothing once they are put back', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const edited = { index: 1, differs: true };

    scene.resolve(ReadReview, first()).expectMount(ResizePanel({}));
    scene.expect(loadButton).toBeAbsent();

    scene.subscription('changes:0', lookedAgain({ files: [edited], added: 2 }));
    scene.expect(loadButton).toHaveText('3');

    scene
      .expect(loadButton)
      .toHaveAttribute('data-tip-detail', '3 files changed since you loaded, 2 not listed yet');

    scene.expect(loadButton).toHaveAttribute('aria-busy', 'false');

    scene.subscription('changes:0', lookedAgain({ files: [], added: 0 }));
    scene.expect(loadButton).toBeAbsent();
  }),
);

it.effect('says it again when the files change after they were put back', () =>
  Effect.gen(function* () {
    const story = yield* start();
    const news = lookedAgain({ files: [], added: 1 });

    story.send(news);
    expect(story.model).toMatchObject({ reached: 'The review is out of date.' });
    story.send(lookedAgain({ files: [], added: 2 }));
    expect(story.model).toMatchObject({ reached: 'The review is out of date.' });
    story.send(lookedAgain({ files: [], added: 0 }));
    expect(story.model).toMatchObject({ reached: '' });
    story.send(news).send(lookedAgain({ branch: 'fix/rounding', files: [], added: 1 }));
    expect(story.model).toMatchObject({ reached: 'The review is out of date.\u00A0' });
  }),
);

it.effect('leaves other words alone when the files change or are put back', () =>
  Effect.gen(function* () {
    const story = yield* start();
    const edited = lookedAgain({ files: [], added: 1 });
    const putBack = lookedAgain({ files: [], added: 0 });

    story.send(edited).send(ReviewMessage.ReachedChange({ index: 1, line: 7, removed: false }));

    expect(story.model).toMatchObject({ reached: 'b.ts, line 7' });
    story.send(putBack);
    expect(story.model).toMatchObject({ newer: undefined, reached: 'b.ts, line 7' });
    story.send(requested).send(edited);
    expect(story.model).toMatchObject({ newer: { added: 1 }, reached: 'Loading changes…' });
    story.send(putBack);
    expect(story.model).toMatchObject({ newer: undefined, reached: 'Loading changes…' });
    story.resolve(ReadAgain, again(all)).resolve(UseVersion, used);
  }),
);

it.effect('names another branch that is checked out, without a number', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const files = [{ index: 1, differs: true }];

    scene.resolve(ReadReview, first()).expectMount(ResizePanel({}));
    scene.subscription('changes:0', lookedAgain({ branch: 'fix/rounding', files, added: 2 }));
    scene.expect(Locator.text('now on fix/rounding')).toExist();
    scene.expect(loadButton).toHaveText('');
  }),
);

const baseNotes = [
  [undefined, 'against main, Compare with another branch'],
  [
    { kind: 'suggested', name: 'feat/one' },
    'against main, Compare with another branch, Built on feat/one, so its changes show too',
  ],
  [
    { kind: 'earlier', commit: 'abcdef0123', isGone: false },
    'against main, Compare with another branch, Rewritten, so this uses its old commit abcdef0',
  ],
  [
    { kind: 'mixed' },
    'against main, Compare with another branch, Also shows changes merged in from main',
  ],
] as const;

it.effect.each(baseNotes)('says what to know about the base: %j', ([baseNote, label]) =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const opened = first();
    const review = { ...opened.review, base: 'main', ...(baseNote ? { baseNote } : {}) };
    const against = Locator.attr('aria-label', label);

    scene.resolve(ReadReview, { ...opened, review }).expectMount(ResizePanel({}));
    scene.expect(against).toHaveText('against main');
  }),
);

it.effect('loads with the button, which shows that it is busy and then goes away', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(ReadReview, first()).expectMount(ResizePanel({}));
    scene.subscription('changes:0', lookedAgain({ files: [], added: 1 }));
    scene.click(loadButton);
    scene.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    scene.expect(loadButton).toHaveAttribute('aria-busy', 'true');
    scene.resolve(ReadAgain, again(all)).resolve(UseVersion, used);
    scene.expect(loadButton).toBeAbsent();
  }),
);

it.effect('forgets what was found about a version that is no longer on screen', () =>
  Effect.gen(function* () {
    const story = yield* start();

    story.send(requested).resolve(ReadAgain, again(all)).resolve(UseVersion, used);
    story.send(lookedAgain({ files: [], added: 1 }, 0));
    expect(story.model).toMatchObject({ newer: undefined });
    story.send(lookedAgain({ files: [], added: 1 }, 1));
    expect(story.model).toMatchObject({ newer: { added: 1 } });
  }),
);

const versioned = (versions: readonly string[]) => {
  const { files, ...review } = reviewOf(['a.ts', 'b.ts', 'c.ts', 'd.ts']);

  const known = versions.flatMap((version, index) => {
    const file = files[index];

    return file ? [{ ...file, version }] : [];
  });

  return { ...review, files: known };
};

it.effect('marks what came with a load until the reader has been there and moved on', () =>
  Effect.gen(function* () {
    const story = yield* start();

    const loadNext = (version: number, versions: readonly string[], marks = noMarks) => {
      const comments = { shown: [] };
      const newer = { version, review: versioned(versions), marks, comments };

      story.send(requested).resolve(ReadAgain, ReviewMessage.LoadedAgain(newer));
      story.resolve(UseVersion, used);
    };

    // Without versions to compare, only the file that was not there is new.
    loadNext(1, ['1', '1', '1', '1']);
    expect(story.model).toMatchObject({ updated: [3] });

    // A viewed file says that it changed since then instead.
    loadNext(2, ['2', '2', '2', '1'], { ...noMarks, changed: [2] });
    expect(story.model).toMatchObject({ selected: 0, updated: [0, 1, 3] });

    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    expect(story.model).toMatchObject({ updated: [1, 3] });

    loadNext(3, ['2', '2', '2', '1']);
    story.send(ReviewMessage.ViewedFile({ index: 2 }));
    expect(story.model).toMatchObject({ updated: [3] });

    // The last files never reach the top of a diff that ends with them.
    story.send(ReviewMessage.PassedEnd({ files: [2, 3] }));
    expect(story.model).toMatchObject({ updated: [] });
  }),
);

const mixed: typeof Review.Type = {
  id: 'loaded',
  folder: '/work',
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

it.effect('a successful review replaces an earlier failure', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(
      ReadReview,
      ReviewMessage.FoundNothing({ reviews: [], now: 0, problem: 'Offline' }),
    );

    story.resolve(EnterStart, ReviewMessage.MovedFocus());

    story.send(
      ReviewMessage.LoadedReview({
        comments: { shown: [] },
        repositories: [],
        review: mixed,
        marks: noMarks,
        choices: { ...choices, grouping: 'kind' },
      }),
    );

    expect(story.model).toEqual({
      state: 'ready',
      review: {
        ...mixed,
        files: [
          { ...mixed.files[0], group: 'Code', kind: 'change', label: 'Modified' },
          {
            ...mixed.files[1],
            group: 'Generated',
            kind: 'new',
            label: 'Added · Starts closed: lock file',
            note: 'Starts closed: lock file',
            closed: true,
          },
        ],
      },
      version: 0,
      load: { step: 'none', version: 0, view: 'newest' },
      loadProblem: undefined,
      since: undefined,
      seenSince: undefined,
      sinceProblem: undefined,
      whole: undefined,
      startsAt: undefined,
      holdsCurrent: false,
      switcher: {
        open: false,
        opening: 0,
        drawn: false,
        query: '',
        found: [],
        finding: [],
        gaveUp: false,
        showsQuiet: false,
        problem: undefined,
        left: [],
        counted: [],
        counting: 'no',
        isEntered: false,
      },
      visited: [],
      newer: undefined,
      updated: [],
      visible: true,
      gone: undefined,
      saves: 0,
      groups: [
        { name: 'Code', count: 1 },
        { name: 'Generated', count: 1 },
      ],
      query: '',
      text: '',
      found: undefined,
      at: 0,
      atMatch: false,
      waits: undefined,
      openMatches: [],
      searchProblem: undefined,
      kinds: [],
      only: '',
      pinned: undefined,
      selection: [],
      anchor: [],
      outside: undefined,
      choices: { ...choices, grouping: 'kind' },
      unsaved: {},
      saving: [],
      exposed: [],
      problem: undefined,
      viewed: [],
      parts: [],
      replaced: [],
      changed: [],
      queue: [],
      cleared: [],
      unsavedMarks: [],
      unsavedPlaces: [],
      unsavedWaited: [],
      undoable: [],
      reading: undefined,
      past: [],
      future: [],
      pointed: undefined,
      marksProblem: undefined,
      sorted: [0, 1],
      comments: [],
      unsavedComments: [],
      savingComments: false,
      commentsProblem: undefined,
      confirmedComments: [],
      commentNotice: undefined,
      deletedComments: [],
      foundUnchanged: [],
      related: { path: '', paths: [] },
      used: 0,
      openedBases: false,
      askedBases: 0,
      unchanged: [],
      justDeleted: 0,
      order: [0, 1],
      sections: [
        { name: 'Queue', files: [], flat: true, folded: false },
        { name: 'Files', files: [0, 1], flat: false, folded: false },
        { name: 'Done', files: [], flat: true, folded: true },
      ],
      matching: [0, 1],
      waiting: [],
      rows: [0, 1],
      listed: [0, 1],
      hidden: [],
      hiddenBy: { lagottoFile: 0, everywhere: 0 },
      passed: [],
      repositories: [],
      settings: { open: false, page: undefined, scope: undefined },
      keyboard: false,
      t3: unaskedT3,
      lacksFont: false,
      fonts: [],
      fileProblem: undefined,
      selected: 0,
      leftFor: [],
      recent: [],
      act: 'visit',
      target: 0,
      wentTo: 0,
      line: undefined,
      sequence: 0,
      beside: closedBeside,
      names: [],
      closed: [1],
      folders: { open: false, closed: false },
      foldFolders: { closed: false, sequence: 0 },
      reached: '',
      shown: [null, null],
      views: [null, null],
      opened: [],
      copyFailed: false,
      editorProblem: undefined,
      copyable: false,
      drawn: 'split',
    });
  }),
);
