import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlCommand } from 'effect/ui/html';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Locator, Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { loaded, marks, review } from '../../../../../tests/reviewStories.ts';
import { ResizePanel } from '../../../../kit/controls/resizer.ts';
import { RowKeys } from '../../../../kit/keyboard/rowKeys.ts';
import { DiffView } from '../../../DiffView/DiffView.ts';
import {
  FadeSwitcher,
  FocusDiff,
  FocusProject,
  LeaveRemoved,
  WaitForRemoved,
} from '../../browser.ts';
import { ReviewMessage } from '../../definition.ts';
import {
  ReadAgain,
  ReadReview,
  RemoveProject,
  RestoreProject,
  SaveComments,
  SaveMarks,
  UseVersion,
} from '../../host.ts';
import { ReviewViewNoDeps } from '../../ReviewView.ts';

const projectAt = (name: string, current = false) => ({
  folder: `/work/${name}/.git`,
  name,
  path: '~/' + name,
  current,
});

const api = projectAt('api');
const shop = projectAt('shop', true);
const web = projectAt('web');

const opening = ReviewMessage.LoadedReview({ ...loaded, repositories: [api, shop, web] });
const nothing = { reviews: [], now: 0 };
const said = 'Removed api. Its folder and comments are untouched.';

const apiReview = {
  folder: '/work/api/main',
  name: 'main',
  project: { name: 'api', path: '~/api' },
  opened: 0,
  isOutdated: false,
};

const startScene = HtmlScene.make(ReviewViewNoDeps, {});

const removeInSettings = (scene: Effect.Success<typeof startScene>, name: string) => {
  scene.click(HtmlLocator.role('button', { name: 'Settings' }));
  scene.resolve(HtmlCommand.WaitForPaint, undefined);
  scene.click(HtmlLocator.role('button', { name: 'Projects' }));
  scene.click(HtmlLocator.role('button', { name: new RegExp('^' + name, 'u') }));
  scene.resolve(FocusProject, ReviewMessage.MovedFocus());
  scene.click(HtmlLocator.role('button', { name: 'Remove from Lagotto' }));
};

const start = Effect.gen(function* () {
  const story = yield* Story.make(ReviewViewNoDeps, {});

  return story.resolve(ReadReview, opening);
});

it.effect('takes another project off the list, and Undo puts it back in its place', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const removed = { project: api };

    story
      .send(ReviewMessage.OpenedSettings({ page: 'projects', project: api.folder }))
      .send(ReviewMessage.PickedRemove({ project: api.folder }))
      .expectExact(RemoveProject.make({ project: api.folder }))
      .resolve(RemoveProject, ReviewMessage.RemovedProject({ project: api.folder, ...nothing }))
      .expectExact(LeaveRemoved.make({}), WaitForRemoved.make({}))
      .resolve(LeaveRemoved, ReviewMessage.MovedFocus())
      .keepPending(WaitForRemoved);

    expect(story.model).toMatchObject({
      repositories: [shop, web],
      settings: { open: true, page: 'projects', scope: undefined },
      review: { folder: review.folder },
      removed,
    });

    story
      .send(ReviewMessage.PickedRestore())
      .resolve(LeaveRemoved, ReviewMessage.MovedFocus())
      .resolve(RestoreProject, ReviewMessage.RestoredProject({ removed }))
      .resolve(WaitForRemoved, ReviewMessage.PassedRemoved());

    expect(story.model).toMatchObject({ repositories: [api, shop, web], removed: undefined });
  }),
);

it.effect('goes to the last review of another project, and back with Undo', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const removed = { project: shop, folder: review.folder };
    const reviews = [apiReview];

    const answer = (version: number, folder: string) =>
      story
        .resolve(FadeSwitcher, ReviewMessage.FadedSwitcher())
        .resolve(FocusDiff, ReviewMessage.FocusedDiff())
        .resolve(
          ReadAgain,
          ReviewMessage.LoadedAgain({
            version,
            review: { ...review, id: 'load ' + version, folder },
            marks,
            comments: { shown: [] },
          }),
        )
        .resolve(UseVersion, ReviewMessage.UsedVersion())
        .resolve(FocusDiff, ReviewMessage.FocusedDiff());

    story
      .send(ReviewMessage.OpenedSettings({ page: 'projects' }))
      .send(ReviewMessage.PickedRemove({ project: shop.folder }))
      .resolve(
        RemoveProject,
        ReviewMessage.RemovedProject({ project: shop.folder, reviews, now: 0 }),
      )
      .keepPending(WaitForRemoved);

    answer(1, apiReview.folder).keepPending(WaitForRemoved);

    // The other review still offers to go back.
    expect(story.model).toMatchObject({
      review: { folder: apiReview.folder },
      settings: { open: false },
      removed,
    });

    story
      .send(ReviewMessage.PickedRestore())
      .resolve(LeaveRemoved, ReviewMessage.MovedFocus())
      .resolve(RestoreProject, ReviewMessage.RestoredProject({ removed }));

    answer(2, review.folder).resolve(WaitForRemoved, ReviewMessage.PassedRemoved());
    expect(story.model).toMatchObject({ review: { folder: review.folder }, removed: undefined });
  }),
);

it.effect('shows the start page after the last project, which can bring it back', () =>
  Effect.gen(function* () {
    const scene = yield* startScene;
    const removed = { project: shop, folder: review.folder };
    const status = HtmlLocator.role('status');

    scene
      .resolve(ReadReview, ReviewMessage.LoadedReview({ ...loaded, repositories: [shop] }))
      .expectMount(ResizePanel({}));

    removeInSettings(scene, 'shop');

    scene
      .resolve(RemoveProject, ReviewMessage.RemovedProject({ project: shop.folder, ...nothing }))
      .resolve(FadeSwitcher, ReviewMessage.FadedSwitcher())
      .resolve(LeaveRemoved, ReviewMessage.MovedFocus())
      .expectMount(RowKeys({ current: 0 }))
      .keepPending(WaitForRemoved);

    scene.expect(status).toHaveText('Removed shop. Its folder and comments are untouched.');

    scene
      .click(HtmlLocator.role('button', { name: 'Undo' }))
      .resolve(LeaveRemoved, ReviewMessage.MovedFocus())
      .resolve(RestoreProject, ReviewMessage.RestoredProject({ removed }))
      .resolve(WaitForRemoved, ReviewMessage.PassedRemoved())
      .expectExact(ReadReview.make({ folder: review.folder }))
      .resolve(ReadReview, loaded)
      .expectMount(ResizePanel({}));
  }),
);

it.effect('says what is wrong when a project cannot be removed, and keeps it', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const message = 'The disk is full.';

    story
      .send(ReviewMessage.PickedRemove({ project: api.folder }))
      .resolve(RemoveProject, ReviewMessage.FailedRemoval({ message }))
      .resolve(FadeSwitcher, ReviewMessage.FadedSwitcher());

    expect(story.model).toMatchObject({
      repositories: [api, shop, web],
      problem: message,
      removed: undefined,
    });
  }),
);

it.effect('offers Undo in Settings while that covers the page, and once', () =>
  Effect.gen(function* () {
    const scene = yield* startScene;

    scene.resolve(ReadReview, opening).expectMount(ResizePanel({}));
    removeInSettings(scene, 'api');

    scene
      .resolve(RemoveProject, ReviewMessage.RemovedProject({ project: api.folder, ...nothing }))
      .resolve(LeaveRemoved, ReviewMessage.MovedFocus())
      .keepPending(WaitForRemoved);

    expect(scene.all(Locator.text(said))).toHaveLength(1);
    expect(scene.all(HtmlLocator.role('button', { name: 'Undo' }))).toHaveLength(1);

    scene.click(HtmlLocator.role('button', { name: 'Close' }));
    scene.resolve(LeaveRemoved, ReviewMessage.MovedFocus());
    scene.resolve(WaitForRemoved, ReviewMessage.PassedRemoved());
    expect(scene.all(Locator.text(said))).toHaveLength(0);
  }),
);

const comment = {
  kind: 'lines' as const,
  id: 'one',
  index: 0,
  lines: { old: [], new: [[1, 1]] as const },
  under: 'new' as const,
  text: 'Why',
};

it.effect('saves a comment before it removes the project on screen, or says that it cannot', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const failed = ReviewMessage.FailedComments({ comments: [comment], message: 'Disk full' });
    const reviews = [apiReview];

    story
      .send(ReviewMessage.ChangedComment({ comment }))
      .resolve(SaveComments, failed)
      .send(ReviewMessage.PickedRemove({ project: shop.folder }))
      .resolve(FadeSwitcher, ReviewMessage.FadedSwitcher())
      .resolve(SaveComments, failed);

    expect(story.model).toMatchObject({
      repositories: [api, shop, web],
      unsavedComments: [{ text: 'Why' }],
    });

    expect(story.model).toHaveProperty(
      'loadProblem',
      'The project is not removed, because some of your marks or comments are not saved. ' +
        'Remove it again to go on without them.',
    );

    // The second time goes on without it, also to the next project.
    story
      .send(ReviewMessage.PickedRemove({ project: shop.folder }))
      .expectExact(FadeSwitcher.make({}), RemoveProject.make({ project: shop.folder }))
      .resolve(FadeSwitcher, ReviewMessage.FadedSwitcher())
      .resolve(
        RemoveProject,
        ReviewMessage.RemovedProject({ project: shop.folder, reviews, now: 0 }),
      )
      .resolve(FadeSwitcher, ReviewMessage.FadedSwitcher())
      .resolve(FocusDiff, ReviewMessage.FocusedDiff())
      .resolve(SaveComments, failed)
      .resolve(ReadAgain, ReviewMessage.FailedLoad({ version: 1, message: 'Gone' }))
      .resolve(LeaveRemoved, ReviewMessage.MovedFocus())
      .resolve(WaitForRemoved, ReviewMessage.PassedRemoved());
  }),
);

it.effect('opens no folder where another branch is checked out by now', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const reviews = [{ ...apiReview, isMoved: true as const }];

    story
      .send(ReviewMessage.PickedRemove({ project: shop.folder }))
      .resolve(FadeSwitcher, ReviewMessage.FadedSwitcher())
      .resolve(
        RemoveProject,
        ReviewMessage.RemovedProject({ project: shop.folder, reviews, now: 0 }),
      )
      .resolve(LeaveRemoved, ReviewMessage.MovedFocus())
      .resolve(WaitForRemoved, ReviewMessage.PassedRemoved());

    expect(story.model).toMatchObject({ state: 'empty', reviews });
  }),
);

it.effect('shows the start page when the next project does not open', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const removed = { project: shop, folder: review.folder };
    const reviews = [apiReview];

    story
      .send(ReviewMessage.PickedRemove({ project: shop.folder }))
      .resolve(FadeSwitcher, ReviewMessage.FadedSwitcher())
      .resolve(
        RemoveProject,
        ReviewMessage.RemovedProject({ project: shop.folder, reviews, now: 0 }),
      )
      .resolve(FadeSwitcher, ReviewMessage.FadedSwitcher())
      .resolve(FocusDiff, ReviewMessage.FocusedDiff())
      .resolve(ReadAgain, ReviewMessage.FailedLoad({ version: 1, message: 'Gone' }))
      .resolve(LeaveRemoved, ReviewMessage.MovedFocus())
      .keepPending(WaitForRemoved);

    expect(story.model).toMatchObject({ state: 'empty', reviews, problem: 'Gone', removed });
    story.resolve(WaitForRemoved, ReviewMessage.PassedRemoved());
  }),
);

it.effect('says in Settings that a comment is not saved, also beside another problem', () =>
  Effect.gen(function* () {
    const scene = yield* startScene;
    const settingsProblem = 'The settings are damaged.';
    const failed = ReviewMessage.FailedComments({ comments: [comment], message: 'Disk full' });
    const answer = { ...loaded, repositories: [api, shop], settingsProblem };

    scene.resolve(ReadReview, ReviewMessage.LoadedReview(answer)).expectMount(ResizePanel({}));
    scene.childEmit(DiffView, { _tag: 'ChangedComment', comment });
    scene.resolve(SaveComments, failed);
    removeInSettings(scene, 'shop');
    scene.resolve(FadeSwitcher, ReviewMessage.FadedSwitcher()).resolve(SaveComments, failed);

    // The notice on the page is behind Settings.
    const settings = HtmlLocator.role('dialog', { name: 'Settings' });
    const alert = HtmlLocator.role('alert').pipe(Locator.inside(settings));

    scene
      .expect(alert)
      .toHaveText(
        'The project is not removed, because some of your marks or comments are not saved. ' +
          'Remove it again to go on without them. The settings are damaged.',
      );
  }),
);

it.effect('saves marks before it removes the project on screen', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const changed = [{ index: 0, viewed: true }];
    const failed = ReviewMessage.FailedMarks({ marks: changed, message: 'Disk full' });

    story.send(ReviewMessage.ToggledViewed({ index: 0 })).keepPending(SaveMarks);

    story
      .send(ReviewMessage.PickedRemove({ project: shop.folder }))
      .resolve(FadeSwitcher, ReviewMessage.FadedSwitcher())
      .expectExact(SaveMarks.make({ marks: changed }))
      .resolve(SaveMarks, failed);

    expect(story.model).toMatchObject({ repositories: [api, shop, web], unsavedMarks: changed });
  }),
);

it.effect('removes the project before it follows T3 to another one', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const folder = '/work/web/topic';

    const opened = (at: number) =>
      ReviewMessage.FoundT3({
        state: 'on',
        work: [],
        isFollowing: true,
        opened: { folder, at },
      });

    story
      .send(opened(1))
      .send(ReviewMessage.ToggledViewed({ index: 0 }))
      .keepPending(SaveMarks)
      .send(ReviewMessage.PickedRemove({ project: shop.folder }))
      .resolve(FadeSwitcher, ReviewMessage.FadedSwitcher())
      .keepPending(SaveMarks)
      .send(opened(2))
      .resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 0, viewed: true }] }))
      .resolve(
        RemoveProject,
        ReviewMessage.RemovedProject({ project: shop.folder, reviews: [apiReview], now: 0 }),
      )
      .resolve(FadeSwitcher, ReviewMessage.FadedSwitcher())
      .resolve(FocusDiff, ReviewMessage.FocusedDiff())
      .keepPending(ReadAgain)
      .keepPending(WaitForRemoved)
      .send(opened(2));

    story
      .resolve(FadeSwitcher, ReviewMessage.FadedSwitcher())
      .resolve(FocusDiff, ReviewMessage.FocusedDiff())
      .expectExact(WaitForRemoved.make({}), ReadAgain.make({ version: 2, folder, leaves: true }))
      .resolve(ReadAgain, ReviewMessage.FailedLoad({ version: 2, message: 'Gone' }))
      .resolve(LeaveRemoved, ReviewMessage.MovedFocus())
      .resolve(WaitForRemoved, ReviewMessage.PassedRemoved());
  }),
);

it.effect('offers Undo again when it did not work', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const removed = { project: api };
    const message = 'The disk is full.';

    story
      .send(ReviewMessage.PickedRemove({ project: api.folder }))
      .resolve(RemoveProject, ReviewMessage.RemovedProject({ project: api.folder, ...nothing }))
      .resolve(LeaveRemoved, ReviewMessage.MovedFocus())
      .keepPending(WaitForRemoved)
      .send(ReviewMessage.PickedRestore())
      .resolve(LeaveRemoved, ReviewMessage.MovedFocus())
      .resolve(RestoreProject, ReviewMessage.FailedRestore({ removed, message }));

    expect(story.model).toMatchObject({ removed, problem: message });
    story.resolve(WaitForRemoved, ReviewMessage.PassedRemoved());
  }),
);
