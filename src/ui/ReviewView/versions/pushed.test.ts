import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { choices, loaded, marks, review } from '../../../../tests/reviewStories.ts';
import type { Work, WorkState } from '../../../core/t3/work.ts';
import { ResizePanel } from '../../../kit/controls/resizer.ts';
import { FocusDiff } from '../browser.ts';
import { ReviewMessage } from '../definition.ts';
import { ReadAgain, ReadReview, UseVersion } from '../host.ts';
import { ReviewViewNoDeps } from '../ReviewView.ts';

const pushed = { branch: 'topic', remote: 'example.com/acme/shop' };

const workIs = (state: WorkState): Work => ({
  title: 'Topic',
  state,
  elsewhere: { ...pushed, computer: 'laptop', repository: '/work/.git' },
});

const found = (work: readonly Work[]) => ReviewMessage.FoundT3({ state: 'on', work });

const newer = (version: number, notTaken?: string) =>
  ReviewMessage.LoadedAgain({
    version,
    review,
    marks,
    comments: { shown: [] },
    chosen: { choices: choices('kind'), repositories: [] },
    ...(notTaken === undefined ? {} : { notTaken }),
  });

const foundPushed = (version: number, commit: string) =>
  ReviewMessage.FoundPushed({ version, pushed: { ...pushed, computer: 'laptop', commit } });

const t3 = 't3:' + JSON.stringify('0\n/work/.git');

const asking = (version: number, state: WorkState) =>
  'pushed:' + JSON.stringify([version, 'laptop', pushed.remote, pushed.branch, state].join('\n'));

const button = HtmlLocator.role('button', { name: /Load changes/u });

const openPage = Effect.gen(function* () {
  const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

  scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
  scene.subscription(t3, found([workIs('works')]));

  return scene;
});

it.effect('offers to load what another computer pushed, and takes it in first', () =>
  Effect.gen(function* () {
    const scene = yield* openPage;

    scene.subscription(asking(0, 'works'), ReviewMessage.FoundPushed({ version: 0, pushed: null }));

    scene.expect(button).toBeAbsent();

    // It asks again once the work there stops.
    scene.subscription(t3, found([workIs('idle')]));
    scene.subscription(asking(0, 'idle'), foundPushed(0, 'c2'));

    scene.expect(button).toHaveAttribute('data-tip-detail', 'New work is pushed from laptop');

    scene.click(button);
    scene.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    scene.expectExact(ReadAgain.make({ version: 1, folder: '/work/topic', pushed }));
    scene.resolve(ReadAgain, newer(1));
    scene.resolve(UseVersion, ReviewMessage.UsedVersion());
    scene.expect(button).toBeAbsent();
  }),
);

const loadPushed = Effect.fn('loadPushed')(function* (answer: ReturnType<typeof newer>) {
  const story = yield* Story.make(ReviewViewNoDeps, {});

  story
    .resolve(ReadReview, loaded)
    .send(found([workIs('idle')]))
    .send(foundPushed(0, 'c2'))
    .send(ReviewMessage.ClickedLoad())
    .resolve(FocusDiff, ReviewMessage.FocusedDiff())
    .resolve(ReadAgain, answer)
    .resolve(UseVersion, ReviewMessage.UsedVersion());

  return story;
});

it.effect('says why the pushed work cannot come here, and still offers it', () =>
  Effect.gen(function* () {
    const story = yield* loadPushed(newer(1, 'No.'));

    expect(story.model).toMatchObject({
      version: 1,
      loadProblem: 'No.',
      reached: '',
      pushed: { commit: 'c2' },
    });

    story.send(ReviewMessage.FoundPushed({ version: 1, pushed: null }));
    expect(story.model).toMatchObject({ pushed: undefined });
  }),
);

it.effect('says nothing about it when a load shows another branch', () =>
  Effect.gen(function* () {
    const answer = newer(1, 'No.');
    const story = yield* loadPushed({ ...answer, review: { ...review, branch: 'other' } });

    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());

    expect(story.model).toMatchObject({ loadProblem: undefined, pushed: undefined });
  }),
);

it.effect('asks no remote about work on this computer', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story
      .resolve(ReadReview, loaded)
      .send(found([workIs('idle'), { title: 'Topic', state: 'idle', folder: '/work/topic' }]))
      .send(ReviewMessage.ClickedLoad())
      .resolve(FocusDiff, ReviewMessage.FocusedDiff())
      .expectExact(ReadAgain.make({ version: 1, folder: '/work/topic' }))
      .resolve(ReadAgain, newer(1))
      .resolve(UseVersion, ReviewMessage.UsedVersion());
  }),
);

it.effect('offers nothing from one remote while the work goes on with another', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const idle = workIs('idle');
    const fork = { ...pushed, computer: 'server', repository: '/work/.git', remote: 'fork' };

    story
      .resolve(ReadReview, loaded)
      .send(found([idle]))
      .send(foundPushed(0, 'c2'))
      .send(found([{ title: 'Topic', state: 'works', elsewhere: fork }, idle]))
      .send(ReviewMessage.ClickedLoad())
      .resolve(FocusDiff, ReviewMessage.FocusedDiff())
      .expectExact(ReadAgain.make({ version: 1, folder: '/work/topic' }))
      .resolve(ReadAgain, newer(1))
      .resolve(UseVersion, ReviewMessage.UsedVersion());
  }),
);

it.effect('names the computer that the work goes on with', () =>
  Effect.gen(function* () {
    const scene = yield* openPage;
    const work = { ...workIs('works').elsewhere, computer: 'server', repository: '/work/.git' };

    scene.subscription(asking(0, 'works'), foundPushed(0, 'c2'));

    scene.subscription(
      t3,
      found([{ title: 'Topic', state: 'works', elsewhere: { ...pushed, ...work } }]),
    );

    scene.expect(button).toHaveAttribute('data-tip-detail', 'New work is pushed from server');
  }),
);
