import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlCommand } from 'effect/ui/html';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Locator, Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { loaded, marks } from '../../../../../tests/reviewStories.ts';
import type { T3State, Work } from '../../../../core/t3/work.ts';
import { ResizePanel } from '../../../../kit/controls/resizer.ts';
import { FadeSwitcher, FocusDiff, RefocusSetting } from '../../browser.ts';
import { ReviewMessage } from '../../definition.ts';
import { ReadAgain, ReadReview, UseVersion } from '../../host.ts';
import { ReviewViewNoDeps } from '../../ReviewView.ts';
import { ConnectT3, DisconnectT3 } from './hostT3.ts';

/** Names the question that the page asks T3 every second, after so many answers of the reader. */
const asking = (answers: number) => 't3:' + JSON.stringify(answers + '\n/work/.git');

const buttonOf = (name: string) => HtmlLocator.role('button', { name });

/** Opens the page while T3 is like this. */
const openPage = Effect.fn('openPage')(function* (state: T3State, work: readonly Work[] = []) {
  const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

  scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
  scene.click(buttonOf('Settings'));
  scene.resolve(HtmlCommand.WaitForPaint, undefined);
  scene.click(buttonOf('T3'));
  scene.subscription(asking(0), ReviewMessage.FoundT3({ state, work }));

  return scene;
});

const field = HtmlLocator.role('textbox', { name: 'Code from T3' });
const code = 'READ-1';

it.effect('connects with a code from T3, and disconnects', () =>
  Effect.gen(function* () {
    const scene = yield* openPage('off');

    scene.expect(buttonOf('Connect')).toBeDisabled();
    scene.type(field, code);
    scene.keydown(field, 'Enter');
    scene.expect(buttonOf('Connect')).toBeDisabled();
    scene.expectExact(ConnectT3.make({ code }));
    scene.resolve(ConnectT3, ReviewMessage.AnsweredT3({ state: 'on' }));
    scene.resolve(RefocusSetting, ReviewMessage.MovedFocus());

    scene.click(buttonOf('Disconnect'));
    scene.resolve(DisconnectT3, ReviewMessage.AnsweredT3({ state: 'off' }));
    scene.resolve(RefocusSetting, ReviewMessage.MovedFocus());
    scene.subscription(asking(2), ReviewMessage.FoundT3({ state: 'off', work: [] }));
    // A code works once.
    scene.expect(field).toHaveValue('');
  }),
);

it.effect('says what went wrong, and lets the reader try again', () =>
  Effect.gen(function* () {
    const scene = yield* openPage('ended');
    const problem = 'T3 did not take the code.';

    scene.type(field, code);
    scene.click(buttonOf('Connect'));
    scene.resolve(ConnectT3, ReviewMessage.AnsweredT3({ problem }));
    scene.resolve(RefocusSetting, ReviewMessage.MovedFocus());
    scene.subscription(asking(1), ReviewMessage.FoundT3({ state: 'ended', work: [] }));
    expect(scene.get(Locator.text(problem))).toBeDefined();
    scene.click(buttonOf('Connect'));
    scene.resolve(ConnectT3, ReviewMessage.AnsweredT3({ state: 'on' }));
    scene.resolve(RefocusSetting, ReviewMessage.MovedFocus());
  }),
);

it.effect('says beside the branch what T3 does on it, for as long as it is connected', () =>
  Effect.gen(function* () {
    const scene = yield* openPage('on', [
      { title: 'Topic', state: 'works', folder: '/work/topic' },
    ]);

    scene.expect(Locator.text('Working')).toExist();
    scene.click(buttonOf('Disconnect'));
    scene.resolve(DisconnectT3, ReviewMessage.AnsweredT3({ state: 'off' }));
    scene.resolve(RefocusSetting, ReviewMessage.MovedFocus());
    scene.expect(Locator.text('Working')).toBeAbsent();
  }),
);

it.effect('shows no old states when T3 could not be told about a disconnect', () =>
  Effect.gen(function* () {
    const scene = yield* openPage('on', [
      { title: 'Topic', state: 'works', folder: '/work/topic' },
    ]);

    scene.click(buttonOf('Disconnect'));
    scene.resolve(DisconnectT3, ReviewMessage.AnsweredT3({ problem: 'T3 still knows Lagotto.' }));
    scene.resolve(RefocusSetting, ReviewMessage.MovedFocus());
    scene.expect(Locator.text('Working')).toBeAbsent();
  }),
);

it.effect('forgets a problem with the saved sign-in once it is gone', () =>
  Effect.gen(function* () {
    const scene = yield* openPage('off');
    const problem = 'Your sign-ins to T3 are damaged.';

    scene.subscription(asking(0), ReviewMessage.FoundT3({ state: 'off', work: [], problem }));
    scene.expect(Locator.text(problem)).toExist();
    scene.subscription(asking(0), ReviewMessage.FoundT3({ state: 'on', work: [] }));
    scene.expect(Locator.text(problem)).toBeAbsent();
  }),
);

it.effect('names the other computers that T3 tells about', () =>
  Effect.gen(function* () {
    const scene = yield* openPage('on');
    const computers = ['laptop', 'server'];

    scene.subscription(asking(0), ReviewMessage.FoundT3({ state: 'on', work: [], computers }));

    expect(
      scene.get(
        Locator.text(
          'Connected. Lagotto can read your threads, and cannot change them. Also shows laptop, server.',
        ),
      ),
    ).toBeDefined();
  }),
);

it.effect('still offers the projects of T3 right after going to another branch', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const newProjects = [{ name: 'shed', folder: '/code/shed', path: '~/shed', threads: [] }];
    const other = { ...loaded.review, folder: '/work/other', branch: 'other' };

    story
      .resolve(ReadReview, loaded)
      .send(ReviewMessage.FoundT3({ state: 'on', work: [], newProjects }))
      .send(ReviewMessage.PickedBranch({ folder: other.folder }))
      .resolve(FadeSwitcher, ReviewMessage.FadedSwitcher())
      .resolve(FocusDiff, ReviewMessage.FocusedDiff())
      .resolve(
        ReadAgain,
        ReviewMessage.LoadedAgain({ version: 1, review: other, marks, comments: { shown: [] } }),
      )
      .resolve(UseVersion, ReviewMessage.UsedVersion())
      .resolve(FocusDiff, ReviewMessage.FocusedDiff());

    expect(story.model).toMatchObject({ review: { folder: other.folder }, newProjects });
  }),
);
