import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Locator, Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { choices, marks, review } from '../../../../tests/reviewStories.ts';
import { linesFrom } from '../../../core/lineRanges.ts';
import type { Marks, Review } from '../../../core/review.ts';
import { ResizePanel } from '../../../kit/controls/resizer.ts';
import { FocusDiff } from '../browser.ts';
import { ReviewMessage } from '../definition.ts';
import { ReadAgain, ReadReview, SaveMarks, ShowLoaded, UseVersion } from '../host.ts';
import { ReviewViewNoDeps } from '../ReviewView.ts';

const reviewOf = (paths: readonly string[], since?: number): typeof Review.Type => ({
  ...review,
  ...(since !== undefined && { since }),
  files: paths.map((path, index) => ({
    path,
    version: path,
    status: 'M',
    first: index,
    pages: [1],
    group: 'code',
    additions: 2,
    deletions: 0,
  })),
});

const all = ['a.ts', 'b.ts', 'c.ts'];

const loaded = ReviewMessage.LoadedReview({
  comments: { shown: [] },
  repositories: [],
  review: reviewOf(all),
  marks,
  choices: choices('folder'),
});

const shown = (version: number, next: typeof Review.Type, viewed: typeof Marks.Type = marks) =>
  ReviewMessage.LoadedAgain({ version, review: next, marks: viewed, comments: { shown: [] } });

const found = ReviewMessage.FoundSince({ version: 0, opened: 1, when: '14:20', edits: 2 });
const pressed = ReviewMessage.PressedSince();
const used = ReviewMessage.UsedVersion();
const showSince = ShowLoaded.make({ version: 1, id: 'loaded', view: 'since' });
const onlyC = shown(1, reviewOf(['c.ts'], 1));

const start = Effect.gen(function* () {
  const story = yield* Story.make(ReviewViewNoDeps, {});

  story.resolve(ReadReview, loaded).send(found);

  return story;
});

it.effect('starts at the first edit, and goes back to how the reader left the whole branch', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    story.send(ReviewMessage.ToggledFiles({ files: [2] }));
    story.send(ReviewMessage.ChangedClosed({ closed: [0] }));
    story.send(ReviewMessage.TypedOnly({ patterns: 'b.ts, c.ts' }));
    story.send(pressed).expectExact(showSince);
    story.resolve(ShowLoaded, onlyC).resolve(UseVersion, used);

    expect(story.model).toMatchObject({
      version: 1,
      selected: 0,
      selection: [],
      only: '',
      startsAt: 0,
      since: { when: '14:20', edits: 2, isNew: false },
      gone: undefined,
      reached: 'Changes since 14:20',
    });

    story.send(pressed);
    story.expectExact(ShowLoaded.make({ version: 2, id: 'loaded', view: 'whole' }));
    story.resolve(ShowLoaded, shown(2, reviewOf(all))).resolve(UseVersion, used);

    expect(story.model).toMatchObject({
      version: 2,
      selected: 2,
      selection: [1, 2],
      closed: [0],
      only: 'b.ts, c.ts',
      updated: [],
      whole: undefined,
      startsAt: undefined,
      since: { when: '14:20', edits: 2, isNew: false },
      reached: 'Whole branch',
    });
  }),
);

it.effect('does not come back to a finished file that a filter leaves out', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const picked = [{ index: 0, lines: linesFrom([], [1, 2]), viewed: true }];
    const viewed = { ...marks, viewed: [0] };

    story.send(ReviewMessage.TypedOnly({ patterns: 'b.ts, c.ts' }));
    story.send(ReviewMessage.PickedFile({ index: 0 }));
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    story.send(ReviewMessage.MarkedLines({ picked, viewed: true, go: true }));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: picked }));

    story.send(pressed).resolve(ShowLoaded, onlyC).resolve(UseVersion, used);
    story.send(pressed);
    story.resolve(ShowLoaded, shown(2, reviewOf(all), viewed)).resolve(UseVersion, used);
    expect(story.model).toMatchObject({ viewed: [0], listed: [1, 2], visiting: undefined });
  }),
);

it.effect('goes on from the line that is being read once the edits are known', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(pressed).resolve(ShowLoaded, onlyC).resolve(UseVersion, used);

    story
      .send(pressed)
      .resolve(ShowLoaded, shown(2, reviewOf(all)))
      .resolve(UseVersion, used);

    story.send(pressed);
    story.resolve(ShowLoaded, shown(3, reviewOf(['c.ts'], 1))).resolve(UseVersion, used);
    expect(story.model).toMatchObject({ version: 3, startsAt: undefined });
  }),
);

it.effect('closes in the whole branch what was viewed among the edits', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const viewed = { ...marks, viewed: [2] };

    story.send(pressed).resolve(ShowLoaded, onlyC).resolve(UseVersion, used);
    story.send(pressed);
    story.resolve(ShowLoaded, shown(2, reviewOf(all), viewed)).resolve(UseVersion, used);
    expect(story.model).toMatchObject({ viewed: [2], closed: [2] });
  }),
);

it.effect('stays quiet about edits that were seen when a load brings nothing', () =>
  Effect.gen(function* () {
    const story = yield* start;

    const load = (version: number, paths: readonly string[], opened = 1) => {
      story.send(ReviewMessage.RequestedLoad());
      story.resolve(ReadAgain, shown(version, reviewOf(paths))).resolve(UseVersion, used);
      story.send(ReviewMessage.FoundSince({ version, opened, when: '14:20', edits: 2 }));
    };

    story.send(pressed).resolve(ShowLoaded, onlyC).resolve(UseVersion, used);
    load(2, all);
    expect(story.model).toMatchObject({ since: { isNew: false } });
    load(3, all, 2);
    expect(story.model).toMatchObject({ since: { isNew: true } });

    story.send(pressed).resolve(ShowLoaded, shown(4, reviewOf(['c.ts'], 1)));
    story.resolve(UseVersion, used);
    load(5, [...all, 'd.ts'], 2);
    expect(story.model).toMatchObject({ since: { isNew: true } });
  }),
);

it.effect('loads the whole branch, and asks again what changed', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(pressed).resolve(ShowLoaded, onlyC).resolve(UseVersion, used);
    story.send(ReviewMessage.RequestedLoad());
    story.expectExact(ReadAgain.make({ version: 2, folder: '/work/topic' }));
    story.resolve(ReadAgain, shown(2, reviewOf([...all, 'd.ts']))).resolve(UseVersion, used);
    expect(story.model).toMatchObject({ since: undefined, whole: undefined, updated: [3] });

    story.send(found);
    expect(story.model).toMatchObject({ since: undefined });
    story.send(ReviewMessage.FoundSince({ version: 2, opened: 2, when: '14:31', edits: 1 }));
    expect(story.model).toMatchObject({ since: { when: '14:31', edits: 1, isNew: true } });
  }),
);

it.effect('waits for a mark that is being saved, and says so when it cannot be', () =>
  Effect.gen(function* () {
    const story = yield* start;

    const failed = ReviewMessage.FailedMarks({
      marks: [],
      places: [{ index: 0, place: 'review', off: false }],
      message: 'Disk full',
    });

    story
      .send(ReviewMessage.ToggledReview({ index: 0 }))
      .keepPending(SaveMarks)
      .send(pressed);

    expect(story.model).toMatchObject({ load: { step: 'waiting', view: 'since' } });
    story.resolve(SaveMarks, failed);

    expect(story.model).toMatchObject({
      load: { step: 'none', version: 0 },
      loadProblem:
        'The new edits are not shown, because some of your marks or comments are not saved. Try again to go on without them.',
    });
  }),
);

it.effect('has nothing to open without edits', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, loaded).send(pressed);

    story
      .send(ReviewMessage.FoundSince({ version: 0, opened: 0, when: '', edits: 0 }))
      .send(pressed);

    expect(story.model).toMatchObject({ version: 0, load: { step: 'none' } });
  }),
);

it.effect('still finds the edits after a copy could not be remembered', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, loaded);
    story.send(ReviewMessage.FailedNoteCopy({ version: 0, message: 'Disk full' }));
    expect(story.model).toMatchObject({ sinceProblem: 'Disk full', since: undefined });
    story.send(found);
    expect(story.model).toMatchObject({ since: { edits: 2, isNew: true } });
  }),
);

it.effect('keeps the way back while another branch is checked out', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const elsewhere = Locator.text('now on other');
    const back = HtmlLocator.role('button', { name: 'Since 14:20' });
    const away = { branch: 'other', files: [], added: 0 };

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.subscription('since:0', found);
    scene.fireDocument('keydown', { key: 'u' }).expectHandled();
    scene.resolve(ShowLoaded, onlyC).resolve(UseVersion, used);
    scene.subscription('changes:1', ReviewMessage.LookedAgain({ version: 1, found: away }));
    scene.expect(elsewhere).toExist();
    scene.expect(back).toHaveAttribute('aria-pressed', 'true');
  }),
);

it.effect('says what is compared below the branch', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const edits = HtmlLocator.role('button', { name: '2 edits since 14:20' });
    const since = HtmlLocator.role('button', { name: 'Since 14:20' });
    const base = Locator.attr('aria-label', 'against main, Compare with another branch');

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.expect(base).toHaveText('against main');
    scene.subscription('since:0', found);
    scene.expect(base).toHaveText('main');
    scene.expect(edits).toHaveAttribute('aria-pressed', 'false');
    scene.expect(edits).toHaveAttribute('data-new', '');
    scene.fireDocument('keydown', { key: 'u' }).expectHandled();
    scene.resolve(ShowLoaded, onlyC).resolve(UseVersion, used);
    scene.expect(since).toHaveAttribute('aria-pressed', 'true');
    scene.expect(since).toHaveAttribute('data-tip-detail', 'against main');
  }),
);

it.effect('says when the next load has nothing to compare with', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const alert = HtmlLocator.role('alert');
    const message = 'The disk is full, so the next load cannot say what is new.';

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.subscription('since:0', ReviewMessage.FailedSince({ version: 0, message }));
    scene.expect(alert).toHaveText(message);
  }),
);

it.effect('gives no file the marked lines of another one after the edits', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const part = { index: 0, lines: { old: [], new: [[2, 2]] }, left: 1 } as const;
    const toggled = ReviewMessage.ToggledViewed({ index: 0 });
    const saved = ReviewMessage.SavedMarks({ marks: [] });
    const partly = { ...marks, viewed: [], parts: [part] };

    story.send(pressed).resolve(ShowLoaded, shown(1, reviewOf(['c.ts'], 1), partly));
    story.resolve(UseVersion, used).send(toggled).resolve(SaveMarks, saved);
    expect(story.model).toMatchObject({ viewed: [0], replaced: [part] });
    story.send(pressed);
    story.resolve(ShowLoaded, shown(2, reviewOf(all), { ...marks, viewed: [0, 2] }));
    story.resolve(UseVersion, used).send(toggled);
    expect(story.model).toMatchObject({ viewed: [2], parts: [] });
    story.resolve(SaveMarks, saved);
  }),
);
