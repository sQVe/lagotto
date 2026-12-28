import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlCommand } from 'effect/ui/html';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Locator } from 'effect/ui/testing';
import { expect } from 'vitest';

import { loaded } from '../../../../../tests/reviewStories.ts';
import type { T3State } from '../../../../core/t3/work.ts';
import { ResizePanel } from '../../../../kit/controls/resizer.ts';
import { RefocusSetting } from '../../browser.ts';
import { ReviewMessage } from '../../definition.ts';
import { ReadReview } from '../../host.ts';
import { ReviewViewNoDeps } from '../../ReviewView.ts';
import { ConnectT3, DisconnectT3, FindT3 } from './hostT3.ts';

const buttonOf = (name: string) => HtmlLocator.role('button', { name });

/** Opens the page while T3 is like this. */
const openPage = Effect.fn('openPage')(function* (state: T3State) {
  const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

  scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
  scene.click(buttonOf('Settings'));
  scene.resolve(HtmlCommand.WaitForPaint, undefined);
  scene.click(buttonOf('T3'));
  scene.resolve(FindT3, ReviewMessage.FoundT3({ state }));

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
    scene.resolve(FindT3, ReviewMessage.FoundT3({ state: 'on' }));

    scene.click(buttonOf('Disconnect'));
    scene.resolve(DisconnectT3, ReviewMessage.AnsweredT3({ state: 'off' }));
    scene.resolve(RefocusSetting, ReviewMessage.MovedFocus());
    scene.resolve(FindT3, ReviewMessage.FoundT3({ state: 'off' }));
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
    scene.resolve(FindT3, ReviewMessage.FoundT3({ state: 'ended' }));
    expect(scene.get(Locator.text(problem))).toBeDefined();
    scene.click(buttonOf('Connect'));
    scene.resolve(ConnectT3, ReviewMessage.AnsweredT3({ state: 'on' }));
    scene.resolve(RefocusSetting, ReviewMessage.MovedFocus());
    scene.resolve(FindT3, ReviewMessage.FoundT3({ state: 'on' }));
  }),
);
