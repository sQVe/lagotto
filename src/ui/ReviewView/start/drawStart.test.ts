import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { expect } from 'vitest';

import { loaded } from '../../../../tests/reviewStories.ts';
import { ResizePanel } from '../../../kit/controls/resizer.ts';
import { RowKeys } from '../../../kit/keyboard/rowKeys.ts';
import { EnterStart } from '../browser.ts';
import { ReviewMessage } from '../definition.ts';
import { FindProject, ReadReview } from '../host.ts';
import { dropsFolder, ReviewViewNoDeps } from '../ReviewView.ts';

const openProject = HtmlLocator.role('button', { name: 'Open project…' });
const minute = 60_000;

const opened = (name: string, project: string, path: string) => ({
  folder: '/work/' + name,
  name,
  project: { name: project, path },
  opened: 0,
  isOutdated: name === 'changed',
});

it.effect('offers to open a project the first time, and says why a folder does not open', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, { picksFolders: true });

    scene
      .resolve(ReadReview, ReviewMessage.FoundNothing({ reviews: [], now: 0 }))
      .resolve(EnterStart, ReviewMessage.MovedFocus())
      .expectMount(RowKeys({ current: 0 }));

    scene.expect(HtmlLocator.role('alert')).toBeAbsent();
    scene.expect(HtmlLocator.role('navigation')).toBeAbsent();
    scene.fireCustomEvent(dropsFolder, { detail: '/work/notes' });
    scene.expectExact(FindProject.make({ dropped: '/work/notes' }));
    scene.resolve(FindProject, ReviewMessage.FailedProject({ message: 'It is not a folder.' }));
    scene.expect(HtmlLocator.role('alert')).toHaveText('It is not a folder.');

    scene
      .click(openProject)
      .resolve(FindProject, ReviewMessage.FoundProject({ folder: '/work/shop' }))
      .expectExact(ReadReview.make({ folder: '/work/shop' }))
      .resolve(ReadReview, loaded)
      .expectMount(ResizePanel({}));

    scene.expect(openProject).toBeAbsent();
  }),
);

it.effect('lists the reviews that were opened last, and opens one', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    const reviews = [
      opened('same', 'shop', '~/shop'),
      opened('changed', 'shop', '~/old/shop'),
      opened('alone', 'other', '~/other'),
    ];

    scene
      .resolve(ReadReview, ReviewMessage.FoundNothing({ reviews, now: 3 * minute }))
      .resolve(EnterStart, ReviewMessage.MovedFocus())
      .expectMount(RowKeys({ current: 0 }));

    const rows = scene.all(HtmlLocator.role('button'));

    // A browser cannot open a project.
    expect(rows).toHaveLength(3);
    // Two projects have the same name, so their paths tell them apart.
    scene.expect(HtmlLocator.role('button', { name: /~\/shop/u })).toExist();
    scene.expect(HtmlLocator.role('button', { name: /~\/old\/shop/u })).toExist();

    scene
      .expect(HtmlLocator.role('paragraph'))
      .toHaveText('To open a project, start Lagotto with --repo and its folder.');

    scene
      .click(HtmlLocator.role('button', { name: /^Changed since you were here/u }))
      .expectExact(ReadReview.make({ folder: '/work/changed' }))
      .resolve(ReadReview, loaded)
      .expectMount(ResizePanel({}));

    scene.expect(HtmlLocator.role('navigation', { name: 'Opened last' })).toBeAbsent();
  }),
);

it.effect('says the name that the reader gave a project also when another one has it', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const reviews = [opened('one', 'Shop', '~/frontend'), opened('two', 'Shop', '~/backend')];

    scene
      .resolve(ReadReview, ReviewMessage.FoundNothing({ reviews, now: 0 }))
      .resolve(EnterStart, ReviewMessage.MovedFocus())
      .expectMount(RowKeys({ current: 0 }));

    scene.expect(HtmlLocator.role('button', { name: /Shop in ~\/frontend/u })).toExist();
    scene.expect(HtmlLocator.role('button', { name: /Shop in ~\/backend/u })).toExist();
  }),
);
