import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Locator, Story } from 'effect/ui/testing';
import { describe, expect } from 'vitest';

import { foundSince, loaded, marks, review } from '../../../../../tests/reviewStories.ts';
import { ResizePanel } from '../../../../kit/controls/resizer.ts';
import { IgnoreHeldEnter } from '../../../../kit/overlays/heldEnter.ts';
import { RestPointer } from '../../../../kit/overlays/restingPointer.ts';
import { FadeSwitcher, FocusDiff, GoToEnd, WaitForDeleted, WaitForProject } from '../../browser.ts';
import { ReviewMessage } from '../../definition.ts';
import {
  CountLeft,
  FindBases,
  FindBranches,
  ReadAgain,
  ReadReview,
  SaveComments,
  SaveMarks,
  ShowLoaded,
  UseVersion,
} from '../../host.ts';
import { ReviewViewNoDeps } from '../../ReviewView.ts';
import { placeOfReader } from '../../versions/newer.ts';

const start = Effect.gen(function* () {
  const story = yield* Story.make(ReviewViewNoDeps, {});

  story.resolve(ReadReview, loaded);

  /** Answers the last load with a review of a worktree. */
  const answer = (version: number, folder: string, branch: string, leaves?: true, marked = false) =>
    story
      .expectExact(
        ReadAgain.make({
          version,
          folder,
          ...(leaves && { leaves }),
          ...(marked ? { previous: { id: 'loaded', files: [0] } } : {}),
        }),
      )
      .resolve(
        ReadAgain,
        ReviewMessage.LoadedAgain({
          version,
          review: { ...review, id: 'load ' + version, folder, branch },
          marks,
          comments: { shown: [] },
        }),
      )
      .resolve(UseVersion, ReviewMessage.UsedVersion());

  /** Answers with another review, which takes the focus. */
  const answerOther = (version: number, folder: string, branch: string) =>
    answer(version, folder, branch, true).resolve(FocusDiff, ReviewMessage.FocusedDiff());

  /** Picks another branch, which leaves the comment that the reader was in. */
  const pick = (folder: string) =>
    story
      .send(ReviewMessage.PickedBranch({ folder }))
      .resolve(FadeSwitcher, ReviewMessage.FadedSwitcher())
      .resolve(FocusDiff, ReviewMessage.FocusedDiff());

  return { story, answer, answerOther, pick };
});

const found = {
  now: 0,
  branches: [
    {
      folder: '/work/other',
      name: 'other',
      isDetached: false,
      commit: 'a',
      isAhead: true,
      isEdited: false,
      remote: 'none' as const,
      changed: 0,
      made: 0,
      comments: 0,
      seen: { at: 0, isOutdated: false },
    },
  ],
};

const others = {
  now: 0,
  branches: ['a', 'b'].flatMap((name) =>
    found.branches.map((branch) => ({ ...branch, name, commit: name, folder: '/work/' + name })),
  ),
};

const countedLeft = (folder: string, left: number) => ReviewMessage.CountedLeft({ folder, left });

describe('the files left', () => {
  it.effect('are counted one branch after another', () =>
    Effect.gen(function* () {
      const { story } = yield* start;

      story.send(ReviewMessage.OpenedSwitcher());
      story.resolve(FindBranches, ReviewMessage.FoundBranches({ repository: '', found: others }));
      story.expectExact(CountLeft.make({ folder: '/work/a' }));
      story.resolve(CountLeft, countedLeft('/work/a', 3));
      story.expectExact(CountLeft.make({ folder: '/work/b' }));
      story.resolve(CountLeft, ReviewMessage.CountedLeft({ folder: '/work/b' }));

      expect(story.model).toMatchObject({
        switcher: { left: [{ folder: '/work/a', left: 3 }], counted: ['/work/a', '/work/b'] },
      });
    }),
  );

  it.effect('stop when the list closes, and are counted again when it opens', () =>
    Effect.gen(function* () {
      const { story } = yield* start;

      story.send(ReviewMessage.OpenedSwitcher());

      story
        .resolve(FindBranches, ReviewMessage.FoundBranches({ repository: '', found: others }))
        .keepPending(CountLeft);

      story
        .send(ReviewMessage.ClosedSwitcher())
        .resolve(FadeSwitcher, ReviewMessage.FadedSwitcher());

      story.resolve(CountLeft, countedLeft('/work/a', 3));

      story.send(ReviewMessage.OpenedSwitcher()).keepPending(FindBranches);
      expect(story.model).toMatchObject({ switcher: { left: [{ folder: '/work/a', left: 3 }] } });
      story.resolve(FindBranches, ReviewMessage.FoundBranches({ repository: '', found: others }));
      story.resolve(CountLeft, countedLeft('/work/a', 2));
      story.resolve(CountLeft, countedLeft('/work/b', 1));

      expect(story.model).toMatchObject({
        switcher: {
          left: [
            { folder: '/work/a', left: 2 },
            { folder: '/work/b', left: 1 },
          ],
        },
      });
    }),
  );

  it.effect('are counted again when the list opened during a count', () =>
    Effect.gen(function* () {
      const { story } = yield* start;
      const answered = ReviewMessage.FoundBranches({ repository: '', found: others });

      story.send(ReviewMessage.OpenedSwitcher());
      story.resolve(FindBranches, answered).keepPending(CountLeft);
      story.send(ReviewMessage.OpenedSwitcher()).keepPending(CountLeft);
      story.resolve(FindBranches, answered);
      story.resolve(CountLeft, countedLeft('/work/a', 9));
      story.expectExact(CountLeft.make({ folder: '/work/a' }));
      story.resolve(CountLeft, countedLeft('/work/a', 8));
      story.resolve(CountLeft, countedLeft('/work/b', 1));

      expect(story.model).toMatchObject({
        switcher: { left: [{ left: 8 }, { left: 1 }], counted: ['/work/a', '/work/b'] },
      });
    }),
  );
});

describe('another branch', () => {
  it.effect('opens, and is the one that loads again', () =>
    Effect.gen(function* () {
      const { story, answer, answerOther, pick } = yield* start;

      pick('/work/other');
      answerOther(1, '/work/other', 'other');

      expect(story.model).toMatchObject({
        review: { folder: '/work/other', branch: 'other' },
        visited: ['/work/topic'],
        reached: 'Loaded other',
        load: { step: 'none', version: 1 },
      });

      story.send(ReviewMessage.RequestedLoad());
      answer(2, '/work/other', 'other');
      expect(story.model).toMatchObject({ visited: ['/work/topic'], reached: 'Loaded changes' });
    }),
  );

  it.effect('leaves the one before it as the first to go back to', () =>
    Effect.gen(function* () {
      const { story, answerOther, pick } = yield* start;

      pick('/work/a');
      answerOther(1, '/work/a', 'a');
      pick('/work/b');
      answerOther(2, '/work/b', 'b');
      expect(story.model).toMatchObject({ visited: ['/work/a', '/work/topic'] });

      pick('/work/a');
      answerOther(3, '/work/a', 'a');
      expect(story.model).toMatchObject({ visited: ['/work/b', '/work/topic'] });
    }),
  );

  it.effect('is another review, also when the name is the same', () =>
    Effect.gen(function* () {
      const { story, answerOther, pick } = yield* start;

      story.send(ReviewMessage.ClickedFile({ index: 1 }));
      pick('/work/copy');
      answerOther(1, '/work/copy', 'topic');
      expect(story.model).toMatchObject({ selected: 0, visited: ['/work/topic'] });
    }),
  );

  it.effect('opens in the same folder once another one is checked out there', () =>
    Effect.gen(function* () {
      const { story, answerOther } = yield* start;
      const [other] = found.branches;
      const now = other ? [{ ...other, folder: '/work/topic', name: 'now' }] : [];

      story.send(ReviewMessage.OpenedSwitcher());

      story.resolve(
        FindBranches,
        ReviewMessage.FoundBranches({ repository: '', found: { ...found, branches: now } }),
      );

      story.resolve(CountLeft, countedLeft('/work/topic', 1));
      story.send(ReviewMessage.PickedBranch({ folder: '/work/topic' }));
      story.resolve(FadeSwitcher, ReviewMessage.FadedSwitcher());
      story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
      answerOther(1, '/work/topic', 'now');
      expect(story.model).toMatchObject({ review: { branch: 'now' }, reached: 'Loaded now' });
    }),
  );

  it.effect('opens in the same folder once a commit without a branch is checked out there', () =>
    Effect.gen(function* () {
      const { story, answerOther } = yield* start;
      const [other] = found.branches;
      const at = { folder: '/work/topic', name: 'topic', isDetached: true };
      const now = other ? [{ ...other, ...at }] : [];

      story.send(ReviewMessage.OpenedSwitcher());

      story.resolve(
        FindBranches,
        ReviewMessage.FoundBranches({ repository: '', found: { ...found, branches: now } }),
      );

      story.resolve(CountLeft, countedLeft('/work/topic', 1));
      story.send(ReviewMessage.PickedBranch({ folder: '/work/topic' }));
      story.resolve(FadeSwitcher, ReviewMessage.FadedSwitcher());
      story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
      answerOther(1, '/work/topic', 'HEAD');
      expect(story.model).toMatchObject({ review: { branch: 'HEAD' } });
    }),
  );

  it.effect('undoes nothing in another repository that took its folder', () =>
    Effect.gen(function* () {
      const { story } = yield* start;
      const comment = { kind: 'review' as const, id: 'a', text: 'Only for the first one.' };

      story.send(ReviewMessage.ChangedComment({ comment }));
      story.resolve(SaveComments, ReviewMessage.SavedComments({ saved: [] }));
      story.send(ReviewMessage.DroppedComment({ comment })).keepPending(WaitForDeleted);
      story.resolve(SaveComments, ReviewMessage.SavedComments({ saved: [] }));
      expect(story.model).toMatchObject({ deletedComments: [{ comments: [comment] }] });

      story.send(ReviewMessage.RequestedLoad());

      story.resolve(
        ReadAgain,
        ReviewMessage.LoadedAgain({
          version: 1,
          review: { ...review, repository: '/work/moved/.git' },
          marks,
          comments: { shown: [] },
        }),
      );

      story.resolve(UseVersion, ReviewMessage.UsedVersion());
      story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
      expect(story.model).toMatchObject({ comments: [], deletedComments: [] });
      story.resolve(WaitForDeleted, ReviewMessage.PassedDeleted());
    }),
  );

  it.effect('takes the place of one that is still loading', () =>
    Effect.gen(function* () {
      const { story, answer, pick } = yield* start;

      pick('/work/a').keepPending(ReadAgain);
      pick('/work/topic');
      answer(2, '/work/topic', 'topic', true);
      expect(story.model).toMatchObject({ review: { folder: '/work/topic' }, visited: [] });
    }),
  );

  it.effect('is compared with its own base, and not with one picked for the last review', () =>
    Effect.gen(function* () {
      const { story, answerOther, pick } = yield* start;

      story.send(ReviewMessage.PickedBase({ name: 'parent' })).keepPending(ReadAgain);
      pick('/work/other');
      answerOther(2, '/work/other', 'other');
      expect(story.model).toMatchObject({ review: { folder: '/work/other' } });
    }),
  );

  it.effect('says why its base is another one, also when a mark came before the answer', () =>
    Effect.gen(function* () {
      const { story, answerOther, pick } = yield* start;
      const leftBase = { name: 'parent', isMerged: true };

      const first = ReviewMessage.LoadedAgain({
        version: 1,
        review: { ...review, id: 'first', folder: '/work/other', branch: 'other', leftBase },
        marks,
        comments: { shown: [] },
      });

      pick('/work/other').keepPending(ReadAgain);
      story.send(ReviewMessage.ToggledViewed({ index: 0 })).keepPending(SaveMarks);
      story.resolve(ReadAgain, first);

      story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 0, viewed: true }] }));

      // The host says it only once.
      answerOther(2, '/work/other', 'other');

      expect(story.model).toMatchObject({
        review: { folder: '/work/other' },
        baseNotice: expect.stringContaining('parent is in ') as string,
      });
    }),
  );

  it.effect('does not open once the reader picks a base for the one on screen', () =>
    Effect.gen(function* () {
      const { story, pick } = yield* start;

      pick('/work/other').keepPending(ReadAgain);
      story.send(ReviewMessage.PickedBase({ name: 'parent' }));

      story.expectExact(
        ReadAgain.make({
          version: 2,
          folder: '/work/topic',
          base: { repository: review.repository, branch: 'topic', name: 'parent' },
        }),
      );

      story.resolve(ReadAgain, ReviewMessage.FailedLoad({ version: 2, message: 'No.' }));
    }),
  );

  it.effect('lists its own branches to compare with when that list is open', () =>
    Effect.gen(function* () {
      const { story, answerOther, pick } = yield* start;
      const bases = { default: { name: 'main', files: 1 }, others: [] };

      pick('/work/other').keepPending(ReadAgain);
      story.send(ReviewMessage.OpenedBases());
      expect(story.model).toMatchObject({ openedBases: true, bases: undefined });
      answerOther(1, '/work/other', 'other').keepPending(FindBases);
      expect(story.model).toMatchObject({ bases: undefined });
      story.resolve(FindBases, ReviewMessage.FoundBases({ bases }));
      expect(story.model).toMatchObject({ bases });
    }),
  );

  it.effect('leaves the list to compare with to the one on screen when it cannot be read', () =>
    Effect.gen(function* () {
      const { story, pick } = yield* start;
      const bases = { default: { name: 'main', files: 1 }, others: [] };

      pick('/work/gone').keepPending(ReadAgain);
      story.send(ReviewMessage.OpenedBases());
      story.resolve(ReadAgain, ReviewMessage.FailedLoad({ version: 1, message: 'It is gone.' }));
      story.resolve(FindBases, ReviewMessage.FoundBases({ bases }));
      expect(story.model).toMatchObject({ review: { folder: '/work/topic' }, bases });
    }),
  );

  it.effect('leaves that list to the one on screen also when marks cannot be saved', () =>
    Effect.gen(function* () {
      const { story, pick } = yield* start;
      const bases = { default: { name: 'main', files: 1 }, others: [] };

      const failed = ReviewMessage.FailedMarks({
        marks: [{ index: 0, viewed: true }],
        message: 'The disk is full.',
      });

      story.send(ReviewMessage.ToggledViewed({ index: 0 })).keepPending(SaveMarks);
      pick('/work/other');
      story.send(ReviewMessage.OpenedBases());
      story.resolve(SaveMarks, failed);
      story.resolve(FindBases, ReviewMessage.FoundBases({ bases }));
      expect(story.model).toMatchObject({ load: { step: 'none' }, bases });
    }),
  );

  it.effect('leaves the one on screen when it cannot be read', () =>
    Effect.gen(function* () {
      const { story, answer, pick } = yield* start;

      pick('/work/gone');
      story.resolve(ReadAgain, ReviewMessage.FailedLoad({ version: 1, message: 'It is gone.' }));

      expect(story.model).toMatchObject({
        review: { folder: '/work/topic' },
        loadProblem: 'It is gone.',
      });

      story.send(ReviewMessage.RequestedLoad());
      answer(2, '/work/topic', 'topic');
    }),
  );

  it.effect('opens after all when marks cannot be saved and the reader goes on', () =>
    Effect.gen(function* () {
      const { story, answerOther, pick } = yield* start;

      const failed = ReviewMessage.FailedMarks({
        marks: [{ index: 0, viewed: true }],
        message: 'The disk is full.',
      });

      story.send(ReviewMessage.ToggledViewed({ index: 0 })).resolve(SaveMarks, failed);
      pick('/work/other');
      story.resolve(SaveMarks, failed);
      expect(story.model).toMatchObject({ load: { step: 'none' }, review: { branch: 'topic' } });

      story.send(ReviewMessage.RequestedLoad());
      answerOther(1, '/work/other', 'other');
    }),
  );

  it.effect('has its own branches to compare with when the reader goes on without the marks', () =>
    Effect.gen(function* () {
      const { story, answerOther, pick } = yield* start;
      const bases = { default: { name: 'main', files: 1 }, others: [] };

      const failed = ReviewMessage.FailedMarks({
        marks: [{ index: 0, viewed: true }],
        message: 'The disk is full.',
      });

      story.send(ReviewMessage.ToggledViewed({ index: 0 })).resolve(SaveMarks, failed);
      pick('/work/other');
      story.resolve(SaveMarks, failed);
      story.send(ReviewMessage.OpenedBases());
      story.resolve(FindBases, ReviewMessage.FoundBases({ bases }));

      story.send(ReviewMessage.RequestedLoad()).keepPending(ReadAgain);
      expect(story.model).toMatchObject({ load: { step: 'reading' }, bases: undefined });
      answerOther(1, '/work/other', 'other').keepPending(FindBases);
      story.resolve(FindBases, ReviewMessage.FoundBases({ bases }));
    }),
  );

  it.effect('says nothing about its base once it cannot be opened', () =>
    Effect.gen(function* () {
      const { story, answer, pick } = yield* start;
      const leftBase = { name: 'parent', isMerged: true };

      const first = ReviewMessage.LoadedAgain({
        version: 1,
        review: { ...review, id: 'first', folder: '/work/other', branch: 'other', leftBase },
        marks,
        comments: { shown: [] },
      });

      pick('/work/other').keepPending(ReadAgain);
      story.send(ReviewMessage.ToggledViewed({ index: 0 })).keepPending(SaveMarks);
      story.resolve(ReadAgain, first);
      story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 0, viewed: true }] }));
      story.resolve(ReadAgain, ReviewMessage.FailedLoad({ version: 2, message: 'It is gone.' }));

      story.send(ReviewMessage.RequestedLoad());
      answer(3, '/work/topic', 'topic', undefined, true);
      expect(story.model).toMatchObject({ baseNotice: undefined });
    }),
  );

  it.effect('is not opened later, once the reader closed that problem', () =>
    Effect.gen(function* () {
      const { story, answer, pick } = yield* start;
      const marked = [{ index: 0, viewed: true }];
      const failed = ReviewMessage.FailedMarks({ marks: marked, message: 'The disk is full.' });

      story.send(ReviewMessage.ToggledViewed({ index: 0 })).resolve(SaveMarks, failed);
      pick('/work/other');
      story.resolve(SaveMarks, failed);
      story.send(ReviewMessage.ClosedLoadProblem()).send(ReviewMessage.RequestedLoad());
      story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: marked }));
      answer(1, '/work/topic', 'topic', undefined, true);
    }),
  );

  it.effect('opens by itself when Enter came before the list', () =>
    Effect.gen(function* () {
      const { story, answerOther } = yield* start;

      story.send(ReviewMessage.OpenedSwitcher()).keepPending(FindBranches);
      story.send(ReviewMessage.TypedBranch({ query: 'oth' })).keepPending(FindBranches);
      story.send(ReviewMessage.EnteredBranch());
      story.resolve(FindBranches, ReviewMessage.FoundBranches({ repository: '', found }));
      story.resolve(FadeSwitcher, ReviewMessage.FadedSwitcher());
      story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
      answerOther(1, '/work/other', 'other');
    }),
  );

  it.effect('does not open when the reader typed on after Enter', () =>
    Effect.gen(function* () {
      const { story } = yield* start;

      story.send(ReviewMessage.OpenedSwitcher()).keepPending(FindBranches);
      story.send(ReviewMessage.EnteredBranch()).keepPending(FindBranches);
      story.send(ReviewMessage.TypedBranch({ query: 'other' }));
      story.resolve(FindBranches, ReviewMessage.FoundBranches({ repository: '', found }));
      story.resolve(CountLeft, countedLeft('/work/other', 1));
      expect(story.model).toMatchObject({ switcher: { open: true }, load: { step: 'none' } });
    }),
  );

  it.effect('counts as the one to come back from while it is still loading', () =>
    Effect.gen(function* () {
      const { story, pick } = yield* start;

      pick('/work/other');

      if (story.model.state !== 'ready') {
        throw new Error('Expected a loaded review');
      }

      expect(placeOfReader(story.model)).toEqual({
        folder: '/work/other',
        visited: ['/work/topic'],
      });

      story.expectExact(ReadAgain.make({ version: 1, folder: '/work/other', leaves: true }));
      story.resolve(ReadAgain, ReviewMessage.FailedLoad({ version: 1, message: 'It is gone.' }));
    }),
  );

  it.effect('does not load the one on screen again', () =>
    Effect.gen(function* () {
      const { story } = yield* start;

      story.send(ReviewMessage.PickedBranch({ folder: '/work/topic' }));
      story.resolve(FadeSwitcher, ReviewMessage.FadedSwitcher());
      expect(story.model).toMatchObject({ load: { step: 'none', version: 0 } });
    }),
  );

  it.effect('opens whole while only the edits since an earlier load are on screen', () =>
    Effect.gen(function* () {
      const { story, answerOther, pick } = yield* start;

      story.send(foundSince()).send(ReviewMessage.PressedSince());

      story.resolve(
        ShowLoaded,
        ReviewMessage.LoadedAgain({
          version: 1,
          review: { ...review, since: 1, files: review.files.slice(1) },
          marks,
          comments: { shown: [] },
        }),
      );

      story.resolve(UseVersion, ReviewMessage.UsedVersion());
      expect(story.model).toMatchObject({ review: { since: 1 }, seenSince: 1 });

      pick('/work/other');
      answerOther(2, '/work/other', 'other');

      expect(story.model).toMatchObject({
        review: { folder: '/work/other', files: [{}, {}] },
        since: undefined,
        seenSince: undefined,
        whole: undefined,
      });
    }),
  );

  it.effect('waits until the marks are saved', () =>
    Effect.gen(function* () {
      const { story, answerOther, pick } = yield* start;

      story.send(ReviewMessage.ToggledViewed({ index: 0 })).keepPending(SaveMarks);
      pick('/work/other');
      expect(story.model).toMatchObject({ load: { step: 'waiting', folder: '/work/other' } });

      story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 0, viewed: true }] }));
      answerOther(1, '/work/other', 'other');
    }),
  );
});

it.effect('lists the branches from the name of the current one', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.click(HtmlLocator.role('button', { name: 'topic' }));
    const input = HtmlLocator.role('combobox', { name: 'Go to branch or project' });

    scene.expect(input).toExist();
    scene.expectMount(RestPointer({})).expectMount(IgnoreHeldEnter({})).keepPending(FindBranches);
    scene.keydown(input, 'Enter', { composing: true }).expectIgnored().keepPending(FindBranches);
    scene.keydown(input, 'Enter', { repeat: true }).expectIgnored();
    scene.resolve(FindBranches, ReviewMessage.FoundBranches({ repository: '', found }));
    scene.expect(HtmlLocator.role('option', { name: /other/u })).toExist();
    scene.resolve(CountLeft, countedLeft('/work/other', 9));
    scene.expect(HtmlLocator.role('option', { name: /9 files left/u })).toExist();
  }),
);

it.effect('says why the branches cannot be listed', () =>
  Effect.gen(function* () {
    const { story } = yield* start;

    story.send(ReviewMessage.OpenedSwitcher());

    story.resolve(
      FindBranches,
      ReviewMessage.FailedBranches({ repository: '', message: 'Git is missing.' }),
    );

    expect(story.model).toMatchObject({ switcher: { open: true, problem: 'Git is missing.' } });
  }),
);

it.effect.each([
  ['the diff', loaded],
  ['a review without changes', { ...loaded, review: { ...review, files: [] } }],
] as const)('names the branch that is opening over %s', ([, shown]) =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const opening = Locator.text('Opening other…');
    const empty = Locator.text('No changes since the merge base.');

    scene.resolve(ReadReview, ReviewMessage.LoadedReview(shown)).expectMount(ResizePanel({}));
    scene.expect(opening).toBeAbsent();
    scene.click(HtmlLocator.role('button', { name: 'topic' }));
    scene.expectMount(RestPointer({})).expectMount(IgnoreHeldEnter({})).keepPending(FindBranches);
    scene.keydown(HtmlLocator.role('combobox', { name: 'Go to branch or project' }), 'Enter');
    scene.resolve(FindBranches, ReviewMessage.FoundBranches({ repository: '', found }));
    scene.resolve(FadeSwitcher, ReviewMessage.FadedSwitcher());
    scene.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    scene.expect(opening).toExist();
    scene.expect(empty).toBeAbsent();
    scene.resolve(ReadAgain, ReviewMessage.FailedLoad({ version: 1, message: 'It is gone.' }));
    scene.expect(opening).toBeAbsent();
  }),
);

it.effect('shows the folder of a worktree without a branch', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const detached = { ...review, folder: '/work/try-one', branch: 'HEAD' };

    scene.resolve(ReadReview, ReviewMessage.LoadedReview({ ...loaded, review: detached }));
    scene.expectMount(ResizePanel({}));
    scene.expect(HtmlLocator.role('button', { name: /try-one/u })).toExist();
  }),
);

const projectsAt = (open: string) =>
  ['here', 'there'].map((name) => ({
    folder: '/repos/' + name,
    name,
    path: '~/' + name,
    current: name === open,
  }));

it.effect('keeps the menu of a project called Recent off the last branches', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    const repositories = projectsAt('here').filter(({ current }) => current);

    repositories.push({ folder: '/repos/there', name: 'Recent', path: '~/there', current: false });

    const [one, two] = others.branches;
    const seen = { at: 1, isOutdated: false };
    const opened = one && two ? [{ ...one, seen }, two] : [];
    const recent = { ...others, branches: opened };

    scene.resolve(ReadReview, ReviewMessage.LoadedReview({ ...loaded, repositories }));
    scene.expectMount(ResizePanel({}));
    scene.click(HtmlLocator.role('button', { name: /topic/u }));
    scene.expectMount(RestPointer({})).expectMount(IgnoreHeldEnter({})).keepPending(FindBranches);

    for (const repository of ['/repos/here', '/repos/there']) {
      const answer = repository === '/repos/here' ? { now: 0, branches: [] } : recent;

      scene.resolve(FindBranches, ReviewMessage.FoundBranches({ repository, found: answer }));
    }

    expect(scene.all(Locator.className('paletteHeading'))).toHaveLength(2);
    expect(scene.all(Locator.attr('data-menu-path', '/repos/there'))).toHaveLength(1);

    scene.resolve(CountLeft, countedLeft('/work/a', 1));
    scene.resolve(CountLeft, countedLeft('/work/b', 1));
  }),
);

const startTwo = Effect.gen(function* () {
  const story = yield* Story.make(ReviewViewNoDeps, {});

  story.resolve(
    ReadReview,
    ReviewMessage.LoadedReview({ ...loaded, repositories: projectsAt('here') }),
  );

  return story;
});

it.effect('lets an early Enter wait for the open project, also when another one is faster', () =>
  Effect.gen(function* () {
    const story = yield* startTwo;

    story.send(ReviewMessage.OpenedSwitcher());

    story
      .expectExact(
        FindBranches.make({ repository: '/repos/here' }),
        FindBranches.make({ repository: '/repos/there' }),
      )
      .keepPending(FindBranches);

    story.send(ReviewMessage.EnteredBranch()).keepPending(FindBranches);

    story
      .resolve(
        FindBranches,
        ReviewMessage.FoundBranches({ repository: '/repos/there', found: others }),
      )
      .keepPending(FindBranches);

    expect(story.model).toMatchObject({ load: { step: 'none' }, switcher: { isEntered: true } });

    story.resolve(FindBranches, ReviewMessage.FoundBranches({ repository: '/repos/here', found }));
    story.resolve(FadeSwitcher, ReviewMessage.FadedSwitcher());
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    expect(story.model).toMatchObject({ load: { folder: '/work/other' } });
    story.resolve(ReadAgain, ReviewMessage.FailedLoad({ version: 1, message: 'It is gone.' }));
  }),
);

it.effect('keeps the other projects when one cannot be read', () =>
  Effect.gen(function* () {
    const story = yield* startTwo;

    story.send(ReviewMessage.OpenedSwitcher());
    story.resolve(FindBranches, ReviewMessage.FoundBranches({ repository: '/repos/here', found }));

    story.resolve(
      FindBranches,
      ReviewMessage.FailedBranches({ repository: '/repos/there', message: 'It is gone.' }),
    );

    story.resolve(CountLeft, countedLeft('/work/other', 1));

    expect(story.model).toMatchObject({
      switcher: { problem: undefined, finding: [], found: [{ repository: '/repos/here' }] },
    });
  }),
);

it.effect('forgets an early Enter when the open project cannot be read', () =>
  Effect.gen(function* () {
    const story = yield* startTwo;
    const message = 'It is gone.';

    story.send(ReviewMessage.OpenedSwitcher()).keepPending(FindBranches);
    story.send(ReviewMessage.EnteredBranch());

    story
      .resolve(FindBranches, ReviewMessage.FailedBranches({ repository: '/repos/here', message }))
      .keepPending(FindBranches);

    story.resolve(
      FindBranches,
      ReviewMessage.FoundBranches({ repository: '/repos/there', found: others }),
    );

    story.resolve(CountLeft, countedLeft('/work/a', 1));
    story.resolve(CountLeft, countedLeft('/work/b', 1));

    expect(story.model).toMatchObject({ load: { step: 'none' }, switcher: { open: true } });
  }),
);

it.effect('shows the open project after a while when the one before is slow', () =>
  Effect.gen(function* () {
    const story = yield* startTwo;
    const own = { ...found, before: '/repos/there' };

    story.send(ReviewMessage.OpenedSwitcher()).keepPending(FindBranches);
    story.send(ReviewMessage.EnteredBranch());

    story
      .resolve(FindBranches, ReviewMessage.FoundBranches({ repository: '/repos/here', found: own }))
      .keepPending(FindBranches)
      .keepPending(WaitForProject);

    story
      .resolve(WaitForProject, ReviewMessage.WaitedForProject({ opening: 1 }))
      .keepPending(FindBranches);

    expect(story.model).toMatchObject({ load: { step: 'none' }, switcher: { counting: 'now' } });

    story
      .resolve(CountLeft, ReviewMessage.CountedLeft({ folder: '/work/other' }))
      .keepPending(FindBranches);

    story.resolve(
      FindBranches,
      ReviewMessage.FailedBranches({ repository: '/repos/there', message: 'It is gone.' }),
    );
  }),
);

it.effect('waits for a slow project once, also when others answer meanwhile', () =>
  Effect.gen(function* () {
    const story = yield* startTwo;
    const own = { ...found, before: '/repos/slow' };
    const slow = { folder: '/repos/slow', name: 'slow', path: '~/slow', current: false };

    story.given((model) =>
      model.state === 'ready' ? { ...model, repositories: [...model.repositories, slow] } : model,
    );

    story.send(ReviewMessage.OpenedSwitcher()).keepPending(FindBranches);

    story
      .resolve(FindBranches, ReviewMessage.FoundBranches({ repository: '/repos/here', found: own }))
      .keepPending(FindBranches);

    story.resolve(
      FindBranches,
      ReviewMessage.FoundBranches({ repository: '/repos/there', found: others }),
    );

    expect(story.interrupted).toEqual([]);

    story
      .resolve(WaitForProject, ReviewMessage.WaitedForProject({ opening: 1 }))
      .keepPending(FindBranches);

    for (const folder of ['/work/other', '/work/a']) {
      story.resolve(CountLeft, countedLeft(folder, 1)).keepPending(FindBranches);
    }

    const message = 'It is gone.';

    story.resolve(
      FindBranches,
      ReviewMessage.FailedBranches({ repository: '/repos/slow', message }),
    );
  }),
);

it.effect('gives a slow project its time again when the list opens once more', () =>
  Effect.gen(function* () {
    const story = yield* startTwo;
    const own = { ...found, before: '/repos/there' };

    story.send(ReviewMessage.OpenedSwitcher()).keepPending(FindBranches);

    story
      .resolve(FindBranches, ReviewMessage.FoundBranches({ repository: '/repos/here', found: own }))
      .keepPending(FindBranches)
      .keepPending(WaitForProject);

    story
      .send(ReviewMessage.ClosedSwitcher())
      .keepPending(FindBranches)
      .keepPending(WaitForProject)
      .resolve(FadeSwitcher, ReviewMessage.FadedSwitcher());

    story
      .send(ReviewMessage.OpenedSwitcher())
      .keepPending(FindBranches)
      .keepPending(WaitForProject);

    story.send(ReviewMessage.EnteredBranch()).keepPending(FindBranches).keepPending(WaitForProject);

    story
      .resolve(WaitForProject, ReviewMessage.WaitedForProject({ opening: 1 }))
      .keepPending(FindBranches);

    expect(story.model).toMatchObject({ switcher: { gaveUp: false, isEntered: true } });

    story.send(ReviewMessage.ClosedSwitcher()).keepPending(FindBranches);
    story.resolve(FadeSwitcher, ReviewMessage.FadedSwitcher()).keepPending(FindBranches);

    for (const repository of ['/repos/there', '/repos/here']) {
      story.resolve(FindBranches, ReviewMessage.FailedBranches({ repository, message: 'Gone' }));
    }
  }),
);

it.effect('goes on after an early Enter when the project before cannot be read', () =>
  Effect.gen(function* () {
    const story = yield* startTwo;
    const own = { ...found, before: '/repos/there' };

    story.send(ReviewMessage.OpenedSwitcher()).keepPending(FindBranches);
    story.send(ReviewMessage.EnteredBranch());

    story
      .resolve(FindBranches, ReviewMessage.FoundBranches({ repository: '/repos/here', found: own }))
      .keepPending(FindBranches)
      .keepPending(WaitForProject);

    expect(story.model).toMatchObject({ load: { step: 'none' } });

    story
      .resolve(
        FindBranches,
        ReviewMessage.FailedBranches({ repository: '/repos/there', message: 'It is gone.' }),
      )
      .keepPending(WaitForProject);

    story.resolve(WaitForProject, ReviewMessage.WaitedForProject({ opening: 1 }));

    story.resolve(FadeSwitcher, ReviewMessage.FadedSwitcher());
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    expect(story.model).toMatchObject({ load: { folder: '/work/other' } });
    story.resolve(ReadAgain, ReviewMessage.FailedLoad({ version: 1, message: 'It is gone.' }));
  }),
);

it.effect('fills in the name of a project, with the cursor after it', () =>
  Effect.gen(function* () {
    const story = yield* startTwo;

    story.send(ReviewMessage.PickedProject({ name: 'there' }));
    story.resolve(GoToEnd, ReviewMessage.WentToEnd());
    expect(story.model).toMatchObject({ switcher: { query: 'there ' } });
  }),
);

it.effect('waits for the project typed before Enter even when another branch matches', () =>
  Effect.gen(function* () {
    const story = yield* startTwo;

    const local = {
      ...found,
      branches: found.branches.map((branch) => Object.assign({}, branch, { name: 'there-fix' })),
    };

    story.send(ReviewMessage.OpenedSwitcher()).keepPending(FindBranches);
    story.send(ReviewMessage.TypedBranch({ query: 'there' })).keepPending(FindBranches);
    story.send(ReviewMessage.EnteredBranch()).keepPending(FindBranches);

    story
      .resolve(
        FindBranches,
        ReviewMessage.FoundBranches({ repository: '/repos/here', found: local }),
      )
      .keepPending(FindBranches)
      .keepPending(WaitForProject);

    expect(story.model).toMatchObject({ load: { step: 'none' }, switcher: { isEntered: true } });

    story.resolve(
      FindBranches,
      ReviewMessage.FoundBranches({ repository: '/repos/there', found: others }),
    );

    story.resolve(WaitForProject, ReviewMessage.WaitedForProject({ opening: 1 }));
    story.resolve(FadeSwitcher, ReviewMessage.FadedSwitcher());
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    expect(story.model).toMatchObject({ load: { folder: '/work/a' } });
    story.resolve(ReadAgain, ReviewMessage.FailedLoad({ version: 1, message: 'Gone' }));
  }),
);
