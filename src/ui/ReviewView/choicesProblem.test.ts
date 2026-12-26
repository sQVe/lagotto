import { NodeServices } from '@effect/platform-node';
import { it } from '@effect/vitest';
import { Effect, FileSystem } from 'effect';
import { HtmlCommand } from 'effect/ui/html';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Locator, Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { makeFolders } from '../../../tests/hosts/makeFolders.ts';
import { loaded, marks, review, saved } from '../../../tests/reviewStories.ts';
import { savedChoices } from '../../core/choices/file.ts';
import { ResizePanel } from '../../kit/controls/resizer.ts';
import { CommandMenu } from '../CommandMenu/CommandMenu.ts';
import { FocusDiff } from './browser.ts';
import { ReviewMessage } from './definition.ts';
import { ReadAgain, ReadReview, SaveChoices, UseVersion } from './host.ts';
import { ReviewViewNoDeps } from './ReviewView.ts';

const damaged = '{ "version": 4, "wrap": fal';
const newer = '{ "version": 1000 }';

const alert = HtmlLocator.role('alert');
const settings = HtmlLocator.role('dialog', { name: 'Settings' });
const byKind = { grouping: 'kind' } as const;
const unwrapped = { wrap: false } as const;

/** Opens a review while the files that hold the choices are as given. */
const start = Effect.fn('start')(function* (texts: { choices?: string; settings?: string }) {
  const files = yield* FileSystem.FileSystem;
  const folders = yield* makeFolders;

  const paths = {
    choices: folders.data + '/choices.json',
    settings: folders.config + '/settings.json',
  };

  yield* files.writeFileString(paths.choices, texts.choices ?? '{ "version": 9 }');
  yield* files.writeFileString(paths.settings, texts.settings ?? '{ "version": 4 }');

  const host = savedChoices(folders);
  const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
  const read = yield* host.read();
  const opened = ReviewMessage.LoadedReview({ comments: { shown: [] }, review, marks, ...read });

  scene.resolve(ReadReview, opened).expectMount(ResizePanel({}));

  return { host, scene, paths };
});

it.live('says that the settings are damaged until a setting replaces them', () =>
  Effect.gen(function* () {
    const { host, scene, paths } = yield* start({ settings: damaged });

    const problem =
      'Your settings in ' +
      paths.settings +
      ' are damaged. Lagotto uses the defaults, and your next setting replaces the file.';

    scene.expect(alert).toHaveText(problem);
    scene.childEmit(CommandMenu, { _tag: 'PickedGrouping', ...byKind });
    yield* host.save(byKind);
    scene.resolve(SaveChoices, saved(byKind)).expect(alert).toHaveText(problem);
    scene.click(HtmlLocator.role('button', { name: 'Settings' }));
    scene.resolve(HtmlCommand.WaitForPaint, undefined);
    scene.expect(alert.pipe(Locator.inside(settings))).toHaveText(problem);

    scene.childEmit(CommandMenu, { _tag: 'PickedWrap', ...unwrapped });
    yield* host.save(unwrapped);
    scene.resolve(SaveChoices, saved(unwrapped)).expect(alert).toBeAbsent();
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('says that the other choices are damaged until one of them replaces them', () =>
  Effect.gen(function* () {
    const { host, scene, paths } = yield* start({ choices: damaged });

    const problem =
      'Your saved choices in ' +
      paths.choices +
      ' are damaged. Lagotto uses the defaults, and your next choice replaces the file.';

    scene.expect(alert).toHaveText(problem);
    scene.childEmit(CommandMenu, { _tag: 'PickedWrap', ...unwrapped });
    yield* host.save(unwrapped);
    scene.resolve(SaveChoices, saved(unwrapped)).expect(alert).toHaveText(problem);

    scene.childEmit(CommandMenu, { _tag: 'PickedGrouping', ...byKind });
    yield* host.save(byKind);
    scene.resolve(SaveChoices, saved(byKind)).expect(alert).toBeAbsent();
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.live('says once what is wrong with each file when neither can be saved', () =>
  Effect.gen(function* () {
    const { host, scene, paths } = yield* start({ choices: newer, settings: newer });

    const newerIn =
      ' are from a newer Lagotto. Update Lagotto to use them. Until then it uses the ';

    const problems =
      'Your saved choices in ' +
      paths.choices +
      newerIn +
      'defaults and saves no choices. Your settings in ' +
      paths.settings +
      newerIn +
      'defaults and saves no settings.';

    scene.expect(alert).toHaveText(problems);
    scene.childEmit(CommandMenu, { _tag: 'PickedGrouping', ...byKind });
    const { message } = yield* Effect.flip(host.save(byKind));
    const failed = ReviewMessage.FailedSave({ changes: byKind, message });
    scene.resolve(SaveChoices, failed).expect(alert).toHaveText(problems);

    scene.click('Close').expect(alert).toBeAbsent();
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);

it.effect('keeps saying what is wrong with the choices after another branch is loaded', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const wrong = { problem: 'Damaged choices', settingsProblem: 'Damaged settings' };
    const read = { marks, comments: { shown: [] } };
    const other = { ...review, branch: 'other' };

    story
      .resolve(ReadReview, { ...loaded, ...wrong })
      .send(ReviewMessage.RequestedLoad())
      .resolve(ReadAgain, ReviewMessage.LoadedAgain({ ...read, version: 1, review: other }))
      .resolve(UseVersion, ReviewMessage.UsedVersion())
      .resolve(FocusDiff, ReviewMessage.FocusedDiff());

    expect(story.model).toMatchObject({
      review: { branch: 'other' },
      choicesProblem: 'Damaged choices',
      settingsProblem: 'Damaged settings',
    });
  }),
);
