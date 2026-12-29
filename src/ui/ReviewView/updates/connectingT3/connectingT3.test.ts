import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlCommand } from 'effect/ui/html';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Locator } from 'effect/ui/testing';
import { expect } from 'vitest';

import { loaded } from '../../../../../tests/reviewStories.ts';
import type { T3State, Work } from '../../../../core/t3/work.ts';
import { ResizePanel } from '../../../../kit/controls/resizer.ts';
import { RefocusSetting } from '../../browser.ts';
import { ReviewMessage } from '../../definition.ts';
import { ReadReview } from '../../host.ts';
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

const field = HtmlLocator.role('textbox', { name: 'Link or code from T3' });
const code = 'READ-1';

it.effect('connects with a code from T3, and disconnects', () =>
  Effect.gen(function* () {
    const scene = yield* openPage('off');

    scene.expect(buttonOf('Connect')).toBeDisabled();
    scene.type(field, code);
    scene.keydown(field, 'Enter');
    scene.expect(buttonOf('Connect')).toBeDisabled();
    scene.expectExact(ConnectT3.make({ code, isElsewhere: false }));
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

it.effect('forgets a code when the field for another computer takes its place', () =>
  Effect.gen(function* () {
    const scene = yield* openPage('on');

    scene.type(
      HtmlLocator.role('textbox', { name: 'Link or code from T3 on another computer' }),
      code,
    );

    scene.subscription(asking(0), ReviewMessage.FoundT3({ state: 'ended', work: [] }));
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

it.effect('shows no old states after a disconnect, and says what is left to do', () =>
  Effect.gen(function* () {
    const scene = yield* openPage('on', [
      { title: 'Topic', state: 'works', folder: '/work/topic' },
    ]);

    scene.click(buttonOf('Disconnect'));

    scene.resolve(
      DisconnectT3,
      ReviewMessage.AnsweredT3({ state: 'off', problem: 'T3 still lists it.' }),
    );

    scene.resolve(RefocusSetting, ReviewMessage.MovedFocus());
    scene.expect(Locator.text('Working')).toBeAbsent();
    scene.expect(Locator.text('T3 still lists it.')).toExist();
  }),
);

it.effect('adds another computer with its link, and stays connected', () =>
  Effect.gen(function* () {
    const scene = yield* openPage('on');
    const link = 'https://vps.example/pair#token=A';
    const others = [{ name: 'vps', state: 'on' }] as const;

    scene.type(
      HtmlLocator.role('textbox', { name: 'Link or code from T3 on another computer' }),
      link,
    );

    scene.click(buttonOf('Add'));
    scene.expectExact(ConnectT3.make({ code: link, isElsewhere: true }));
    scene.expect(buttonOf('Disconnect')).toExist();
    scene.resolve(ConnectT3, ReviewMessage.AnsweredT3({}));
    // The button to disconnect could be pressed by mistake.
    scene.expectExact(RefocusSetting.make({ setting: 'followT3' }));
    scene.resolve(RefocusSetting, ReviewMessage.MovedFocus());
    scene.subscription(asking(1), ReviewMessage.FoundT3({ state: 'on', work: [], others }));
    scene.expect(Locator.text('Connected to vps.')).toExist();
  }),
);

it.effect('can disconnect other computers when T3 is not connected on this one', () =>
  Effect.gen(function* () {
    const scene = yield* openPage('off');
    const others = [{ name: 'vps', state: 'ended' }] as const;

    scene.expect(buttonOf('Disconnect')).toBeAbsent();
    scene.subscription(asking(0), ReviewMessage.FoundT3({ state: 'off', work: [], others }));
    scene.expect(field).toExist();
    scene.click(buttonOf('Disconnect'));
    scene.resolve(DisconnectT3, ReviewMessage.AnsweredT3({ state: 'off' }));
    scene.resolve(RefocusSetting, ReviewMessage.MovedFocus());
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
