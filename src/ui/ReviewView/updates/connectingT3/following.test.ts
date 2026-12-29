import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlCommand } from 'effect/ui/html';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Locator, Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { loaded, marks, review } from '../../../../../tests/reviewStories.ts';
import type { FoundT3 } from '../../../../core/t3/work.ts';
import { ResizePanel } from '../../../../kit/controls/resizer.ts';
import { FadeSwitcher, FocusDiff, RefocusSetting } from '../../browser.ts';
import { ReviewMessage } from '../../definition.ts';
import { FindBranches, ReadAgain, ReadReview, SaveComments, UseVersion } from '../../host.ts';
import { ReviewViewNoDeps } from '../../ReviewView.ts';
import { CheckOut, FollowT3, NoteChoice } from './hostT3.ts';

type Follow = NonNullable<(typeof FoundT3.Type)['follow']>;

const other = '/work/other';

/** Names the question that the page asks T3 every second, after so many answers of the reader. */
const asking = (answers: number) => 't3:' + JSON.stringify(answers + '\n/work/.git');

const buttonOf = (name: string) => HtmlLocator.role('button', { name });
const turner = HtmlLocator.role('switch', { name: 'Follow T3' });

const start = Effect.gen(function* () {
  const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

  scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));

  const answer = (follow: Follow, answers = 0) =>
    scene.subscription(asking(answers), ReviewMessage.FoundT3({ state: 'on', work: [], follow }));

  const openSettings = () => {
    scene.click(buttonOf('Settings'));
    scene.resolve(HtmlCommand.WaitForPaint, undefined);
    scene.click(buttonOf('T3'));
  };

  /** Takes the review of a worktree that the page asks for by itself. */
  const expectOpening = (folder: string) => {
    scene.resolve(FadeSwitcher, ReviewMessage.FadedSwitcher());
    scene.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    scene.expectExact(ReadAgain.make({ version: 1, folder, leaves: true }));

    scene.resolve(
      ReadAgain,
      ReviewMessage.LoadedAgain({
        version: 1,
        review: { ...review, id: 'opened', folder, branch: 'opened' },
        marks,
        comments: { shown: [] },
      }),
    );

    scene.expectMount(ResizePanel({}));
    scene.resolve(UseVersion, ReviewMessage.UsedVersion());
    scene.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    scene.expect(Locator.text('opened')).toExist();
  };

  return { scene, answer, openSettings, expectOpening };
});

const on = (folder: string, at: number): Follow => ({ state: 'on', opened: { folder, at } });

it.effect('goes to a thread that is opened in T3, but not to the one from before', () =>
  Effect.gen(function* () {
    const { scene, answer, expectOpening } = yield* start;

    answer(on(other, 1));
    scene.expect(Locator.text('Opening ')).toBeAbsent();
    answer(on(other, 2));
    expectOpening(other);
  }),
);

it.effect('does not go later to a thread from before, whose worktree was not there yet', () =>
  Effect.gen(function* () {
    const { scene, answer } = yield* start;

    answer({ state: 'on', opened: { at: 1 } });
    answer(on(other, 1));
    scene.expect(Locator.text('Opening ')).toBeAbsent();
  }),
);

const startStory = Effect.gen(function* () {
  const story = yield* Story.make(ReviewViewNoDeps, {});

  story.resolve(ReadReview, loaded);

  const answer = (follow: Follow) =>
    story.send(ReviewMessage.FoundT3({ state: 'on', work: [], follow }));

  /** Takes what goes with leaving the review on screen. */
  const leave = () =>
    story
      .resolve(FadeSwitcher, ReviewMessage.FadedSwitcher())
      .resolve(FocusDiff, ReviewMessage.FocusedDiff());

  return { story, answer, leave };
});

it.effect('stays on a branch that the reader picked after the thread was opened', () =>
  Effect.gen(function* () {
    const { story, answer, leave } = yield* startStory;

    answer(on('/work/topic', 1));
    story.send(ReviewMessage.PickedBranch({ folder: '/work/picked' }));
    leave();
    story.resolve(NoteChoice, ReviewMessage.WentByHand({ at: 5 }));
    story.keepPending(ReadAgain);
    answer(on(other, 4));
    expect(story.model).toMatchObject({ load: { folder: '/work/picked' } });
    answer(on(other, 6));
    leave();

    story.resolve(
      ReadAgain,
      ReviewMessage.LoadedAgain({
        version: 2,
        review: { ...review, id: 'opened', folder: other },
        marks,
        comments: { shown: [] },
      }),
    );

    story.resolve(UseVersion, ReviewMessage.UsedVersion());
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    expect(story.model).toMatchObject({ review: { folder: other } });
  }),
);

it.effect('stays while a branch that the reader picked is checked out', () =>
  Effect.gen(function* () {
    const { story, answer } = yield* startStory;
    const away = { repository: '/work/.git', branch: 'away', remote: 'example.com/lagotto' };

    answer(on('/work/topic', 1));
    story.send(ReviewMessage.PickedAway(away));
    story.resolve(NoteChoice, ReviewMessage.WentByHand({ at: 5 }));
    story.keepPending(CheckOut);
    answer(on(other, 4));
    expect(story.model).toMatchObject({ load: { step: 'none' } });
    story.resolve(CheckOut, ReviewMessage.FailedCheckOut({ ...away, problem: 'Not pushed.' }));
  }),
);

it.effect('never leaves a comment that cannot be saved', () =>
  Effect.gen(function* () {
    const { story, answer, leave } = yield* startStory;
    const comment = { kind: 'review' as const, id: 'a', text: 'Why?' };
    const failed = ReviewMessage.FailedComments({ comments: [comment], message: 'Not saved.' });

    answer({ state: 'on' });
    story.send(ReviewMessage.ChangedComment({ comment }));
    story.resolve(SaveComments, failed);

    for (const at of [1, 2]) {
      answer(on(other + at, at));
      leave();
      story.expectExact(SaveComments.make({ comments: [comment] }));
      story.resolve(SaveComments, failed);
    }

    expect(story.model).toMatchObject({ load: { step: 'none' }, unsavedComments: [comment] });
  }),
);

it.effect('goes to the first thread that is opened after T3 had none', () =>
  Effect.gen(function* () {
    const { answer, expectOpening } = yield* start;

    answer({ state: 'on' });
    answer(on(other, 1));
    expectOpening(other);
  }),
);

it.effect('stays when the thread works on the branch on screen', () =>
  Effect.gen(function* () {
    const { scene, answer } = yield* start;

    answer(on(other, 1));
    answer(on('/work/topic', 2));
    scene.expect(Locator.text('Opening ')).toBeAbsent();
    // Going on with the same thread is nothing new.
    answer(on('/work/topic', 2));
    scene.expect(Locator.text('Opening ')).toBeAbsent();
  }),
);

it.effect('cannot be turned on before Lagotto is connected to T3', () =>
  Effect.gen(function* () {
    const { scene, openSettings } = yield* start;
    const follow = { state: 'never' } as const;

    scene.subscription(asking(0), ReviewMessage.FoundT3({ state: 'off', work: [], follow }));
    openSettings();
    scene.expect(turner).toBeDisabled();
  }),
);

it.effect('takes a code once, and goes to what is open now', () =>
  Effect.gen(function* () {
    const { scene, answer, openSettings, expectOpening } = yield* start;

    answer({ state: 'never' });
    openSettings();
    scene.type(HtmlLocator.role('textbox', { name: 'Code from T3 to follow it' }), ' READ-1 ');
    scene.click(buttonOf('Follow'));
    scene.expectExact(FollowT3.make({ isOn: true, code: 'READ-1' }));
    scene.resolve(FollowT3, ReviewMessage.AnsweredFollow({ problem: 'T3 did not take the code.' }));
    scene.resolve(RefocusSetting, ReviewMessage.MovedFocus());
    scene.expect(Locator.text('T3 did not take the code.')).toExist();

    scene.click(buttonOf('Follow'));
    scene.resolve(FollowT3, ReviewMessage.AnsweredFollow({ isOn: true }));
    scene.resolve(RefocusSetting, ReviewMessage.MovedFocus());
    scene.expect(turner).toExist();
    answer(on(other, 1), 1);
    expectOpening(other);
  }),
);

it.effect('takes a code with Enter, but not an empty one', () =>
  Effect.gen(function* () {
    const { scene, answer, openSettings } = yield* start;
    const field = HtmlLocator.role('textbox', { name: 'Code from T3 to follow it' });

    answer({ state: 'never' });
    openSettings();
    scene.keydown(field, 'Enter').expectIgnored();
    scene.type(field, 'READ-1');
    scene.keydown(field, 'Enter');
    scene.expectExact(FollowT3.make({ isOn: true, code: 'READ-1' }));
    scene.resolve(FollowT3, ReviewMessage.AnsweredFollow({ isOn: true }));
    scene.resolve(RefocusSetting, ReviewMessage.MovedFocus());
  }),
);

it.effect('turns off without a code', () =>
  Effect.gen(function* () {
    const { scene, answer, openSettings } = yield* start;

    answer({ state: 'on' });
    openSettings();
    scene.click(turner);
    scene.expectExact(FollowT3.make({ isOn: false }));
    scene.resolve(FollowT3, ReviewMessage.AnsweredFollow({ isOn: false }));
    answer({ state: 'off' }, 1);
    scene.expect(buttonOf('Not following T3')).toBeAbsent();
  }),
);

it.effect('says beside the branch that it no longer follows, until it does', () =>
  Effect.gen(function* () {
    const { scene, answer } = yield* start;

    answer({ state: 'changed' });
    scene.expect(buttonOf('Not following T3')).toExist();
    answer({ state: 'on' });
    scene.expect(buttonOf('Not following T3')).toBeAbsent();
  }),
);

const away = { repository: '/work/.git', branch: 'topic', remote: 'example.com/lagotto' };
const away2 = { ...away, branch: 'later' };

const onOther = (at: number, there = away): Follow => ({
  state: 'on',
  opened: { away: { computer: 'vps', ...there }, at },
});

const checkOut = buttonOf('Check out topic from vps');

it.effect('stays when only another computer has the branch, and offers it', () =>
  Effect.gen(function* () {
    const { scene, answer, expectOpening } = yield* start;

    answer({ state: 'on' });
    answer(onOther(1));
    scene.expect(Locator.text('Opening ')).toBeAbsent();
    scene.click(checkOut);
    scene.expectExact(CheckOut.make(away));
    scene.expect(checkOut).toBeAbsent();
    scene.resolve(CheckOut, ReviewMessage.CheckedOut({ ...away, folder: other }));
    scene.resolve(NoteChoice, ReviewMessage.WentByHand({ at: 2 }));
    expectOpening(other);
    scene.expect(checkOut).toBeAbsent();
  }),
);

it.effect('says why the branch could not be checked out, and offers it again', () =>
  Effect.gen(function* () {
    const { scene, answer } = yield* start;

    answer({ state: 'on' });
    answer(onOther(1));
    scene.click(checkOut);
    scene.resolve(CheckOut, ReviewMessage.FailedCheckOut({ ...away, problem: 'Not pushed.' }));
    scene.expect(Locator.text('Not pushed.')).toExist();
    scene.expect(checkOut).toExist();
  }),
);

it.effect('stays when the reader opens another thread while a branch is checked out', () =>
  Effect.gen(function* () {
    const { story, answer } = yield* startStory;

    answer({ state: 'on' });
    answer(onOther(1));
    story.send(ReviewMessage.TookOffer());
    story.keepPending(CheckOut);
    answer(onOther(2, away2));
    story.resolve(CheckOut, ReviewMessage.CheckedOut({ ...away, folder: other }));

    expect(story.model).toMatchObject({
      load: { step: 'none' },
      t3: { follow: { offer: { branch: 'later' } } },
    });
  }),
);

it.effect('no longer offers a branch once the reader goes to another one', () =>
  Effect.gen(function* () {
    const { scene, answer } = yield* start;

    answer({ state: 'on' });
    answer(onOther(1));
    scene.expect(checkOut).toExist();
    answer(on('/work/topic', 2));
    scene.expect(checkOut).toBeAbsent();
  }),
);

it.effect('adds another computer, and stays where the reader is', () =>
  Effect.gen(function* () {
    const { scene, answer, openSettings } = yield* start;
    const link = 'https://vps.example/pair#token=A';

    answer(on(other, 1));
    openSettings();

    scene.type(HtmlLocator.role('textbox', { name: 'Link from T3 on another computer' }), link);
    scene.click(buttonOf('Add'));
    scene.expectExact(FollowT3.make({ isOn: true, code: link }));
    scene.resolve(FollowT3, ReviewMessage.AnsweredFollow({ isOn: true }));
    scene.resolve(RefocusSetting, ReviewMessage.MovedFocus());
    answer({ ...on(other, 1), others: [{ name: 'vps', state: 'on' }] }, 1);
    scene.expect(Locator.text('Follows vps.')).toExist();
    scene.expect(Locator.text('Opening ')).toBeAbsent();
  }),
);

it.effect('names the other computer that it no longer follows, but not one that is asleep', () =>
  Effect.gen(function* () {
    const { scene, answer } = yield* start;

    answer({ state: 'on', others: [{ name: 'vps', state: 'stopped' }] });
    scene.expect(buttonOf('Not following vps')).toBeAbsent();
    answer({ state: 'on', others: [{ name: 'vps', state: 'ended' }] });
    scene.expect(buttonOf('Not following vps')).toExist();
  }),
);

it.effect.each([
  ['the thread is gone', { state: 'on', opened: { at: 1 } }],
  ['its branch got a worktree here', on(other, 1)],
  ['the reader disconnects', { state: 'never' }],
] as const)('takes the offer back when %s', ([, next]) =>
  Effect.gen(function* () {
    const { scene, answer } = yield* start;

    answer({ state: 'on' });
    answer(onOther(1));
    scene.expect(checkOut).toExist();
    answer(next);
    scene.expect(checkOut).toBeAbsent();
  }),
);

it.effect(
  'stays when a branch arrives that was offered before, with the list of branches open',
  () =>
    Effect.gen(function* () {
      const { story, answer } = yield* startStory;

      answer({ state: 'on' });
      answer(onOther(1));
      story.send(ReviewMessage.TookOffer());
      story.keepPending(CheckOut);
      answer(onOther(2, away2));

      story.send(ReviewMessage.OpenedSwitcher());

      story.resolve(
        FindBranches,
        ReviewMessage.FoundBranches({ repository: '', found: { now: 0, branches: [] } }),
      );

      story.resolve(CheckOut, ReviewMessage.CheckedOut({ ...away, folder: other }));
      expect(story.model).toMatchObject({ load: { step: 'none' } });
    }),
);

it.effect('goes to a thread on another computer while T3 is stopped on this one', () =>
  Effect.gen(function* () {
    const { scene, answer, expectOpening } = yield* start;
    const others = [{ name: 'vps', state: 'on' as const }];

    answer({ state: 'stopped', others });
    scene.resolve(NoteChoice, ReviewMessage.WentByHand({ at: 5 }));
    // T3 starts here, and says what was open before.
    answer({ ...on(other, 4), others });
    scene.expect(Locator.text('Opening ')).toBeAbsent();
    answer({ state: 'stopped', others, opened: { folder: other, at: 6 } });
    expectOpening(other);
  }),
);

it.effect('stays after the reader opens a thread of an unknown project during a checkout', () =>
  Effect.gen(function* () {
    const { story, answer } = yield* startStory;

    answer({ state: 'on' });
    answer(onOther(1));
    story.send(ReviewMessage.TookOffer());
    story.keepPending(CheckOut);
    answer({ state: 'on', opened: { at: 2 } });
    story.resolve(CheckOut, ReviewMessage.CheckedOut({ ...away, folder: other }));
    expect(story.model).toMatchObject({ load: { step: 'none' } });
  }),
);

it.effect('can be turned off when T3 ended the sign-in here, but not on another computer', () =>
  Effect.gen(function* () {
    const { scene, answer, openSettings } = yield* start;

    answer({ state: 'ended', others: [{ name: 'vps', state: 'on' }] });
    scene.resolve(NoteChoice, ReviewMessage.WentByHand({ at: 1 }));
    openSettings();
    scene.expect(HtmlLocator.role('textbox', { name: 'Code from T3 to follow it' })).toExist();
    scene.click(turner);
    scene.expectExact(FollowT3.make({ isOn: false }));
    scene.resolve(FollowT3, ReviewMessage.AnsweredFollow({ isOn: false }));
  }),
);
