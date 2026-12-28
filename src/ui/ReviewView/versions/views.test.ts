import { it } from '@effect/vitest';
import { Effect, Struct } from 'effect';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Locator, Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { choices, foundSince, marks, move, review } from '../../../../tests/reviewStories.ts';
import { linesFrom } from '../../../core/lineRanges.ts';
import type { Marks, Review } from '../../../core/review.ts';
import { ResizePanel } from '../../../kit/controls/resizer.ts';
import { FocusDiff, WaitForNotice } from '../browser.ts';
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

const found = foundSince();
const pressed = ReviewMessage.PressedSince();
const used = ReviewMessage.UsedVersion();
const showSince = ShowLoaded.make({ version: 1, id: 'loaded', view: 'since' });
const onlyC = shown(1, reviewOf(['c.ts'], 1));

const start = Effect.gen(function* () {
  const story = yield* Story.make(ReviewViewNoDeps, {});

  story.resolve(ReadReview, loaded).send(found);

  return story;
});

const editsIn = (paths: readonly string[], isAll = true) =>
  foundSince().files.flatMap((file) => paths.map((path) => ({ ...file, path, isAll })));

const wholeName = 'Whole branch, 3 files, 6 lines added, 0 lines removed';
const lastLoad = 'compared with the version you had before your last load';
const sinceName = 'Since your load at 14:20, 1 file, 2 lines added, 0 lines removed';

const kindOf = (path: string) => (path === 'c.ts' ? ('code' as const) : ('docs' as const));

const withKinds = (next: typeof Review.Type): typeof Review.Type => ({
  ...next,
  files: next.files.map((file) => ({ ...file, group: kindOf(file.path) })),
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
      selection: [0],
      only: 'b.ts, c.ts',
      startsAt: undefined,
      since: { when: '14:20', edits: 2, isNew: false },
      gone: undefined,
      reached: 'Since your load at 14:20',
    });

    story.send(pressed);
    story.expectExact(ShowLoaded.make({ version: 2, id: 'loaded', view: 'whole' }));
    story.resolve(ShowLoaded, shown(2, reviewOf(all))).resolve(UseVersion, used);

    expect(story.model).toMatchObject({
      version: 2,
      selected: 1,
      selection: [1, 2],
      closed: [0],
      only: 'b.ts, c.ts',
      updated: [],
      whole: undefined,
      startsAt: 1,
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

it.effect('hides the same kinds of files among the edits, also when none is left', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const whole = withKinds(reviewOf(all));

    story.resolve(ReadReview, ReviewMessage.LoadedReview({ ...loaded, review: whole })).send(found);
    story.send(ReviewMessage.PickedKind({ kind: 'Docs' })).send(pressed);
    story.resolve(ShowLoaded, shown(1, withKinds(reviewOf(['c.ts'], 1))));
    story.resolve(UseVersion, used);
    expect(story.model).toMatchObject({ kinds: ['Docs'], listed: [], hidden: [0] });
    story.send(pressed).resolve(ShowLoaded, shown(2, whole)).resolve(UseVersion, used);
    expect(story.model).toMatchObject({ kinds: ['Docs'], listed: [0, 1], hidden: [2] });
  }),
);

it.effect('keeps what the reader filters and selects among the edits', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.ToggledFiles({ files: [0, 2] })).send(pressed);
    story.resolve(ShowLoaded, shown(1, reviewOf(['b.ts', 'c.ts'], 1))).resolve(UseVersion, used);
    expect(story.model).toMatchObject({ selection: [1] });
    story.send(ReviewMessage.ClearedSelection());
    story.send(ReviewMessage.TypedQuery({ query: 'b' })).send(pressed);
    story.resolve(ShowLoaded, shown(2, reviewOf(all))).resolve(UseVersion, used);
    expect(story.model).toMatchObject({ selection: [], query: 'b', listed: [1] });
  }),
);

it.effect('goes back after a filter among the edits to the same file in the whole branch', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const alone = { ...choices('folder'), oneFile: true };

    story.resolve(ReadReview, ReviewMessage.LoadedReview({ ...loaded, choices: alone }));
    story.send(found).send(pressed);
    story.resolve(ShowLoaded, shown(1, reviewOf(['b.ts', 'c.ts'], 1))).resolve(UseVersion, used);
    story.send(ReviewMessage.ClickedFile({ index: 0 }));
    story.send(ReviewMessage.TypedOnly({ patterns: 'c.ts' }));
    expect(story.model).toMatchObject({ selected: 1, leftFor: [0] });

    story.send(pressed);
    story.resolve(ShowLoaded, shown(2, reviewOf(all))).resolve(UseVersion, used);
    story.send(ReviewMessage.TypedOnly({ patterns: '' }));
    expect(story.model).toMatchObject({ selected: 1, leftFor: [] });
  }),
);

it.effect('stays in the open file when it has edits, also the first time', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.ClickedFile({ index: 2 })).send(pressed);
    story.resolve(ShowLoaded, shown(1, reviewOf(['a.ts', 'c.ts'], 1))).resolve(UseVersion, used);
    expect(story.model).toMatchObject({ selected: 1 });

    story
      .send(pressed)
      .resolve(ShowLoaded, shown(2, reviewOf(all)))
      .resolve(UseVersion, used);

    expect(story.model).toMatchObject({ selected: 2, startsAt: undefined });
  }),
);

it.effect('goes past a file that shows only for its comment, to one with edits', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(pressed);
    story.resolve(ShowLoaded, shown(1, reviewOf(['b.ts', 'c.ts'], 1))).resolve(UseVersion, used);
    expect(story.model).toMatchObject({ selected: 1, startsAt: 1 });

    story
      .send(pressed)
      .resolve(ShowLoaded, shown(2, reviewOf(all)))
      .resolve(UseVersion, used);

    expect(story.model).toMatchObject({ selected: 0, startsAt: 0 });
  }),
);

it.effect('keeps selected files that the reader could not see among the edits', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const some = reviewOf(['b.ts', 'c.ts'], 1);

    story.send(ReviewMessage.ToggledFiles({ files: [0, 1] })).send(pressed);
    story.resolve(ShowLoaded, shown(1, some)).resolve(UseVersion, used);
    story.send(ReviewMessage.ToggledFiles({ files: [1] })).send(pressed);
    story.resolve(ShowLoaded, shown(2, reviewOf(all))).resolve(UseVersion, used);
    expect(story.model).toMatchObject({ selection: [0, 1, 2] });
    story.send(pressed).resolve(ShowLoaded, shown(3, some)).resolve(UseVersion, used);
    story.send(ReviewMessage.ClearedSelection()).send(pressed);
    story.resolve(ShowLoaded, shown(4, reviewOf(all))).resolve(UseVersion, used);
    expect(story.model).toMatchObject({ selection: [] });
  }),
);

it.effect('forgets the selected files when the reader picks only one among the edits', () =>
  Effect.gen(function* () {
    const pick = Effect.fnUntraced(function* (index: number) {
      const story = yield* start;
      const some = reviewOf(['b.ts', 'c.ts'], 1);

      story.send(ReviewMessage.ToggledFiles({ files: [0, 1] })).send(pressed);
      story.resolve(ShowLoaded, shown(1, some)).resolve(UseVersion, used);
      story.send(ReviewMessage.PickedOnly({ index })).send(pressed);
      story.resolve(ShowLoaded, shown(2, reviewOf(all))).resolve(UseVersion, used);

      return story.model;
    });

    // The first one was selected before too, beside a file that the edits lack.
    expect(yield* pick(0)).toMatchObject({ selection: [1] });
    expect(yield* pick(1)).toMatchObject({ selection: [2] });
  }),
);

it.effect('goes back to no file that the reader has filtered out since', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(pressed).resolve(ShowLoaded, onlyC).resolve(UseVersion, used);
    story.send(ReviewMessage.TypedOnly({ patterns: 'c.ts' })).send(pressed);
    story.resolve(ShowLoaded, shown(2, reviewOf(all))).resolve(UseVersion, used);
    expect(story.model).toMatchObject({ selected: 2, startsAt: undefined, listed: [2] });
  }),
);

it.effect('goes back to a file without edits only when the reader stayed where that led', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const some = (version: number) => shown(version, reviewOf(['a.ts', 'c.ts'], 1));

    story.send(pressed).resolve(ShowLoaded, some(1)).resolve(UseVersion, used);

    story
      .send(pressed)
      .resolve(ShowLoaded, shown(2, reviewOf(all)))
      .resolve(UseVersion, used);

    story.send(ReviewMessage.ClickedFile({ index: 1 })).send(pressed);
    story.resolve(ShowLoaded, some(3)).resolve(UseVersion, used);
    expect(story.model).toMatchObject({ selected: 1 });
    story.send(ReviewMessage.ClickedFile({ index: 0 })).send(pressed);
    story.resolve(ShowLoaded, shown(4, reviewOf(all))).resolve(UseVersion, used);
    expect(story.model).toMatchObject({ selected: 0, startsAt: undefined });
  }),
);

it.effect('marks the same files as updated in both views, until the reader has been there', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const now = reviewOf(all);
    const load = ReviewMessage.RequestedLoad();

    const before = {
      ...now,
      files: now.files.map((file) => ({ ...file, version: 'old ' + file.path })),
    };

    story.resolve(ReadReview, ReviewMessage.LoadedReview({ ...loaded, review: before }));
    story.send(load).resolve(ReadAgain, shown(1, now)).resolve(UseVersion, used);
    story.send(foundSince({ version: 1, files: editsIn(['b.ts', 'c.ts']) }));
    expect(story.model).toMatchObject({ updated: [0, 1, 2] });
    story.send(pressed);
    story.resolve(ShowLoaded, shown(2, reviewOf(['b.ts', 'c.ts'], 1))).resolve(UseVersion, used);
    expect(story.model).toMatchObject({ updated: [0, 1] });
    story.send(ReviewMessage.ClickedFile({ index: 1 })).send(pressed);
    story.resolve(ShowLoaded, shown(3, now)).resolve(UseVersion, used);
    expect(story.model).toMatchObject({ updated: [0, 2] });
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
      story.send(foundSince({ version, opened }));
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

    story.expectExact(
      ReadAgain.make({
        version: 2,
        folder: '/work/topic',
        editsOf: { branch: 'topic', base: 'main' },
      }),
    );

    story.resolve(ReadAgain, shown(2, reviewOf([...all, 'd.ts']))).resolve(UseVersion, used);
    expect(story.model).toMatchObject({ since: undefined, whole: undefined, updated: [3] });

    story.send(found);
    expect(story.model).toMatchObject({ since: undefined });
    story.send(foundSince({ version: 2, opened: 2, when: '14:31', edits: 1 }));
    expect(story.model).toMatchObject({ since: { when: '14:31', edits: 1, isNew: true } });
  }),
);

it.effect('stays among the edits, at the same file, when the reader loads there', () =>
  Effect.gen(function* () {
    const story = yield* start;
    // The whole branch has no edits of d.ts left, so only the comparison lists it.
    const files = [...editsIn(['b.ts', 'c.ts']), ...editsIn(['d.ts'])];
    const now = foundSince({ opened: 2, when: '14:31', edits: 3, files });
    const { review: edits } = shown(2, reviewOf(['b.ts', 'c.ts', 'd.ts'], 2));

    story.send(ReviewMessage.ToggledFiles({ files: [1] })).send(pressed);
    story.resolve(ShowLoaded, shown(1, reviewOf(['c.ts', 'd.ts'], 1))).resolve(UseVersion, used);
    story.send(ReviewMessage.ClearedSelection());
    story.send(ReviewMessage.ViewedFile({ index: 1 }));
    story.send(ReviewMessage.ChangedClosed({ closed: [0] }));

    story.send(ReviewMessage.RequestedLoad());

    story.expectExact(
      ReadAgain.make({
        version: 2,
        folder: '/work/topic',
        editsOf: { branch: 'topic', base: 'main' },
      }),
    );

    story.resolve(ReadAgain, {
      ...shown(2, reviewOf([...all, 'e.ts'])),
      edits: {
        found: Struct.omit(now, ['_tag', 'version']),
        review: edits,
        marks,
        comments: { shown: [] },
      },
    });

    story.resolve(UseVersion, used);

    expect(story.model).toMatchObject({
      version: 2,
      review: { since: 2, files: [{ path: 'b.ts' }, { path: 'c.ts' }, { path: 'd.ts' }] },
      selected: 2,
      closed: [1],
      since: { when: '14:31', edits: 3, isNew: false },
      whole: { files: [{}, {}, {}, { path: 'e.ts' }], updated: [3] },
      load: { step: 'none' },
    });

    story.send(pressed);
    story.expectExact(ShowLoaded.make({ version: 3, id: 'loaded', view: 'whole' }));
    story.resolve(ShowLoaded, shown(3, reviewOf([...all, 'e.ts']))).resolve(UseVersion, used);
    expect(story.model).toMatchObject({ whole: undefined, since: { edits: 3 } });
  }),
);

/** Loads while the edits are on screen, and finds these files with edits again. */
const loadAmong = (
  version: number,
  {
    whole = all,
    listed,
    edited = listed,
  }: Record<'listed', readonly string[]> & Partial<Record<'whole' | 'edited', readonly string[]>>,
) => {
  const edits = foundSince({ opened: version, files: editsIn(edited) });

  return {
    ...shown(version, reviewOf(whole)),
    edits: {
      found: Struct.omit(edits, ['_tag', 'version']),
      review: reviewOf(listed, version),
      marks,
      comments: { shown: [] },
    },
  };
};

it.effect('goes to the next file with edits, and says only when a file left the whole branch', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(pressed).resolve(ShowLoaded, onlyC).resolve(UseVersion, used);
    story.send(ReviewMessage.RequestedLoad());
    // The first one shows only for its comment.
    story.resolve(ReadAgain, loadAmong(2, { listed: ['a.ts', 'b.ts'], edited: ['b.ts'] }));
    story.resolve(UseVersion, used);
    expect(story.model).toMatchObject({ selected: 1, gone: undefined, reached: 'Loaded changes' });

    story.send(ReviewMessage.RequestedLoad());
    story.resolve(ReadAgain, loadAmong(3, { whole: ['a.ts'], listed: ['a.ts'] }));
    story.resolve(UseVersion, used).expectExact(WaitForNotice.make({}));
    expect(story.model).toMatchObject({ selected: 0, gone: 'b.ts is no longer in the diff.' });
    story.resolve(WaitForNotice, ReviewMessage.CompletedNotice());
  }),
);

it.effect('goes back to the file that the reader came from, also when a load brings it edits', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.ViewedFile({ index: 0 }));
    story.send(pressed).resolve(ShowLoaded, onlyC).resolve(UseVersion, used);
    story.send(ReviewMessage.RequestedLoad());
    story.resolve(ReadAgain, loadAmong(2, { listed: ['a.ts', 'c.ts'] })).resolve(UseVersion, used);
    expect(story.model).toMatchObject({ selected: 1 });

    story
      .send(pressed)
      .resolve(ShowLoaded, shown(3, reviewOf(all)))
      .resolve(UseVersion, used);

    expect(story.model).toMatchObject({ selected: 0, startsAt: 0 });
  }),
);

it.effect('keeps a kind that only the edits have while the reader loads there', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const edits = withKinds(reviewOf(['b.ts', 'c.ts'], 1));
    const next = loadAmong(2, { whole: ['c.ts'], listed: ['b.ts', 'c.ts'] });

    story.send(pressed).resolve(ShowLoaded, shown(1, edits)).resolve(UseVersion, used);
    story.send(ReviewMessage.PickedKind({ kind: 'Docs' }));
    story.send(ReviewMessage.RequestedLoad());
    story.resolve(ReadAgain, { ...next, edits: { ...next.edits, review: edits } });
    story.resolve(UseVersion, used);
    expect(story.model).toMatchObject({ kinds: ['Docs'], version: 2 });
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

    story.send(foundSince({ opened: 0, when: '', edits: 0, files: [] })).send(pressed);
    story.send(ReviewMessage.PickedView({ view: 'since' }));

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
    const back = HtmlLocator.role('button', { name: sinceName });
    const away = { branch: 'other', files: [], added: 0 };

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.subscription('since:0', found);
    scene.fireDocument('keydown', { key: 'w' }).expectHandled();
    scene.resolve(ShowLoaded, onlyC).resolve(UseVersion, used);
    scene.subscription('changes:1', ReviewMessage.LookedAgain({ version: 1, found: away }));
    scene.expect(elsewhere).toExist();
    scene.expect(back).toHaveAttribute('aria-pressed', 'true');
  }),
);

it.effect('says what is compared below the branch', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const whole = HtmlLocator.role('button', { name: wholeName });
    const since = HtmlLocator.role('button', { name: sinceName });
    const base = Locator.attr('aria-label', 'against main, Compare with another branch');

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.expect(base).toHaveText('against main');
    scene.expect(Locator.text('Whole branch')).toExist();
    scene.expect(whole).toBeAbsent();
    scene.subscription('since:0', found);
    scene.expect(base).toHaveText('against main');
    scene.expect(whole).toHaveAttribute('aria-pressed', 'true');
    scene.expect(since).toHaveAttribute('aria-pressed', 'false');
    scene.expect(since).toHaveAttribute('data-new', '');
    scene.expect(since).toHaveAttribute('data-tip-detail', lastLoad);
    scene.click(whole).click(since).expectExact(showSince);
    scene.resolve(ShowLoaded, onlyC).resolve(UseVersion, used);
    scene.expect(whole).toHaveAttribute('aria-pressed', 'false');
    scene.expect(since).toHaveAttribute('aria-pressed', 'true');
    scene.expect(Locator.attr('data-new')).toBeAbsent();
  }),
);

it.effect('compares each file among the edits with the whole branch', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const [a, b, c] = reviewOf(all).files;

    const untracked = {
      path: 'moved.ts',
      status: '?',
      group: 'code',
      first: 0,
      pages: [1],
    } as const;

    const moved = { ...untracked, additions: 60, deletions: 0 };
    const whole = { ...review, files: [a, b, c, moved].flatMap((file) => file ?? []) };
    const renamed = { ...moved, status: 'R', from: 'gone.ts', additions: 0 };
    const listed = reviewOf(['a.ts', 'b.ts', 'c.ts', 'back.ts'], 1);

    const files = [
      ...editsIn(['b.ts', 'back.ts'], false),
      ...editsIn(['c.ts']),
      { ...renamed, isAll: true },
    ];

    story.resolve(ReadReview, ReviewMessage.LoadedReview({ ...loaded, review: whole }));
    story.send(foundSince({ files })).send(pressed);

    story.resolve(ShowLoaded, shown(1, { ...listed, files: [...listed.files, renamed] }));
    story.resolve(UseVersion, used);

    const lines = { additions: 2, deletions: 0 };

    expect(story.model).toMatchObject({
      review: {
        files: [
          { inWhole: { ...lines, isEdited: false } },
          { inWhole: { ...lines, isEdited: true } },
          { inWhole: 'same' },
          { inWhole: 'none' },
          { inWhole: { additions: 60, deletions: 0, isEdited: true } },
        ],
      },
    });

    story.send(pressed).resolve(ShowLoaded, shown(2, whole)).resolve(UseVersion, used);
    expect(JSON.stringify(story.model)).not.toContain('inWhole');
  }),
);

it.effect('names the start by the copy of comments when that decided it', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.subscription('since:0', foundSince({ isCopied: true }));
    scene.expect(Locator.text('Since you copied comments')).toExist();
  }),
);

it.effect('says without the sidebar that only the edits are open', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const chosen = { ...choices('folder'), sidebar: false };
    const alone = Locator.className('sinceButton');

    scene.resolve(ReadReview, ReviewMessage.LoadedReview({ ...loaded, choices: chosen }));
    scene.expectMount(ResizePanel({})).subscription('since:0', found);
    scene.expect(alone).toHaveText('2 edits since 14:20');
    scene.fireDocument('keydown', { key: 'w' }).expectHandled();
    scene.resolve(ShowLoaded, onlyC).resolve(UseVersion, used);
    scene.expect(alone).toHaveText('Since your load at 14:20');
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

const edited = onlyC.review.files.map((file) =>
  Object.assign({}, file, { version: 'only', additions: 1 }),
);

const editedFile = shown(1, { ...onlyC.review, files: edited });

it.effect('moves and undoes the same files on both sides of a change of view', () =>
  Effect.gen(function* () {
    const story = yield* start;
    move(story, ReviewMessage.ToggledReview({ index: 1 }));
    story.send(pressed).resolve(ShowLoaded, onlyC).resolve(UseVersion, used);
    move(story, ReviewMessage.ToggledReview({ index: 0 }));

    const queue = [
      { index: 1, off: false },
      { index: 2, off: false },
    ];

    const back = shown(2, reviewOf(all), { ...marks, queue });
    story.send(pressed).resolve(ShowLoaded, back).resolve(UseVersion, used);

    move(story, ReviewMessage.PickedUndo());
    expect(story.model).toMatchObject({ waiting: [1] });
    move(story, ReviewMessage.PickedUndo());
    expect(story.model).toMatchObject({ waiting: [] });
    move(story, ReviewMessage.PickedRedo());
    move(story, ReviewMessage.PickedRedo());
    expect(story.model).toMatchObject({ queue });
  }),
);

it.effect('undo restores the queue position before a file with no new edits', () =>
  Effect.gen(function* () {
    const story = yield* start;

    const queue = [
      { index: 2, off: false },
      { index: 1, off: false },
    ];

    move(story, ReviewMessage.MovedFiles({ files: [2], to: 'review' }));
    move(story, ReviewMessage.ToggledReview({ index: 1 }));
    const subset = shown(1, reviewOf(['c.ts'], 1), { ...marks, queue: [{ index: 0, off: false }] });
    story.send(pressed).resolve(ShowLoaded, subset).resolve(UseVersion, used);
    move(story, ReviewMessage.ToggledReview({ index: 0 }));

    story
      .send(ReviewMessage.RequestedLoad())
      .resolve(ReadAgain, loadAmong(2, { listed: ['c.ts'] }))
      .resolve(UseVersion, used);

    const back = shown(3, reviewOf(all), { ...marks, queue: queue.slice(1) });
    story.send(pressed).resolve(ShowLoaded, back).resolve(UseVersion, used);
    move(story, ReviewMessage.PickedUndo());
    expect(story.model).toMatchObject({ queue });
  }),
);

it.effect('a mark on the edits alone follows their lines into the whole branch', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(pressed).resolve(ShowLoaded, editedFile).resolve(UseVersion, used);
    move(story, ReviewMessage.ToggledViewed({ index: 0 }));
    const parts = [{ index: 2, lines: linesFrom([], [8]), left: 1 }];
    const fromEdits = [{ index: 0, lines: [[1, 8] as const] }];
    const back = shown(2, reviewOf(all), { ...marks, parts, fromEdits });
    story.send(pressed).resolve(ShowLoaded, back).resolve(UseVersion, used);
    move(story, ReviewMessage.PickedUndo());
    expect(story.model).toMatchObject({ parts: [], viewed: [] });
    move(story, ReviewMessage.PickedRedo());
    expect(story.model).toMatchObject({ parts, viewed: [] });
  }),
);

it.effect('undo brings a file cleared among the edits back in the whole review', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(pressed).resolve(ShowLoaded, editedFile).resolve(UseVersion, used);
    move(story, ReviewMessage.PickedClear());
    const cleared = [{ index: 2, changed: false }];

    const back = shown(2, reviewOf(all), { ...marks, cleared });
    story.send(pressed).resolve(ShowLoaded, back).resolve(UseVersion, used);

    move(story, ReviewMessage.PickedUndo());
    expect(story.model).toMatchObject({ cleared: [] });
  }),
);
