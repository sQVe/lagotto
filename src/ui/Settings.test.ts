import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlScene, HtmlLocator } from 'effect/ui/html/testing';

import { SettingsNoDeps, SettingsMessage, MarkdownPreference } from './Settings.ts';

it.effect('opens the saved Markdown default and reports a failed save', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(SettingsNoDeps, {});

    scene
      .click(HtmlLocator.role('button', { name: 'Settings' }))
      .resolve(MarkdownPreference, SettingsMessage.LoadedDefault({ rendered: true }))
      .expect(HtmlLocator.role('heading', { name: 'Settings' }))
      .toExist();

    scene
      .click('Source')
      .resolve(MarkdownPreference, SettingsMessage.FailedSave())
      .expect(HtmlLocator.role('alert'))
      .toHaveText('Could not save your preference.');

    scene.click('Back to review');
  }),
);
