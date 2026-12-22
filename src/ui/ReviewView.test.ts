import { it } from '@effect/vitest';
import { Effect, Schema } from 'effect';
import { Component } from 'effect/ui';
import { HtmlScene, HtmlLocator } from 'effect/ui/html/testing';
import { Locator, Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import type { Review } from '../core/review.ts';
import { DiffView } from '../kit/DiffView.ts';
import { FileTree } from '../kit/FileTree.ts';
import { ResizePanel } from '../kit/resizer.ts';
import { ActionMenu } from './ActionMenu.ts';
import { FileFilter } from './FileFilter.ts';
import {
  ReadReview,
  ReviewMessage,
  ReviewViewNoDeps,
  SaveGrouping,
  WaitForNotice,
} from './ReviewView.ts';

const review: typeof Review.Type = {
  branch: 'topic',
  base: 'main',
  files: [
    {
      path: 'one.ts',
      status: 'M',
      first: 0,
      pages: [1],
      group: 'code',
      additions: 1,
      deletions: 1,
    },
    {
      path: 'pnpm-lock.yaml',
      status: 'A',
      first: 1,
      pages: [1],
      group: 'generated',
      reason: 'lock file',
      additions: 1,
      deletions: 0,
    },
  ],
};

const loaded = ReviewMessage.LoadedReview({ review, grouping: 'kind' });

it.effect('selects the first change and follows file selection', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    story.expectExact(ReadReview).resolve(ReadReview, loaded);
    expect(story.model).toMatchObject({ selected: 0 });
    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    expect(story.model).toMatchObject({ selected: 1 });
  }),
);

it.effect('opens another file from the list', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene
      .resolve(ReadReview, loaded)
      .expectMount(ResizePanel())
      .childEmit(FileTree, { _tag: 'Selected', index: 1 })
      .expect(HtmlLocator.role('heading', { name: 'pnpm-lock.yamlAdded' }))
      .toExist();
  }),
);

it.effect('shows the host failure', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene
      .resolve(ReadReview, ReviewMessage.FailedReview({ message: 'No base' }))
      .expect(HtmlLocator.role('alert'))
      .toHaveText('No base');
  }),
);

it.effect.prop(
  'the last file selected wins regardless of earlier clicks',
  [Schema.Array(Schema.Literals([0, 1]))],
  ([indices]) =>
    Effect.gen(function* () {
      const story = yield* Story.make(ReviewViewNoDeps, {});
      story.resolve(ReadReview, loaded);

      for (const index of indices) {
        story.send(ReviewMessage.ClickedFile({ index }));
      }

      expect(story.model).toMatchObject({ selected: indices.at(-1) ?? 0 });
    }),
);

it.effect('a successful review replaces an earlier failure', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    story.resolve(ReadReview, ReviewMessage.FailedReview({ message: 'Offline' })).send(loaded);

    expect(story.model).toEqual({
      state: 'ready',
      review: {
        ...review,
        files: [
          { ...review.files[0], group: 'Code', kind: 'change', label: 'Modified' },
          {
            ...review.files[1],
            group: 'Generated',
            kind: 'new',
            label: 'Added · Starts closed: lock file',
            note: 'Starts closed: lock file',
            closed: true,
          },
        ],
      },
      groups: [
        { name: 'Code', count: 1 },
        { name: 'Generated', count: 1 },
      ],
      name: '',
      kinds: [],
      grouping: 'kind',
      order: [0, 1],
      listed: [0, 1],
      selected: 0,
      act: 'jump',
      target: 0,
      sequence: 0,
      closed: [1],
      copyFailed: false,
    });
  }),
);

it.effect('keeps the same files mounted through navigation until a new review loads', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    story.resolve(ReadReview, loaded);

    const files = () => {
      const model = story.model;

      if (model.state !== 'ready') {
        throw new Error('Expected a loaded review');
      }

      return model.review.files;
    };

    const initial = files();

    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    story.send(ReviewMessage.ViewedFile({ index: 0 }));
    expect(files()).toBe(initial);

    story.send(ReviewMessage.LoadedReview({ review: { ...review, files: [] }, grouping: 'kind' }));
    expect(files()).toEqual([]);
  }),
);

it.effect('narrows by name and kind, counts the files and shows all again', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const count = HtmlLocator.role('status');

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel());
    scene.expect(count).toHaveText('2 files');

    scene.childEmit(FileFilter, { _tag: 'TypedName', name: 'ONE' });
    scene.expect(count).toHaveText('1 of 2 files');

    scene.childEmit(FileFilter, { _tag: 'PickedKind', kind: 'Generated' });
    scene.expect(count).toHaveText('0 of 2 files');
    scene.expect(Locator.text('No files match.')).toExist();
    scene.expect(HtmlLocator.role('heading', { level: 2 })).toHaveCount(0);

    scene.click('Show all');
    scene.expect(count).toHaveText('2 files');
  }),
);

it.effect('picking a kind twice shows every file again', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    story.resolve(ReadReview, loaded);
    story.send(ReviewMessage.PickedKind({ kind: 'Generated' }));
    expect(story.model).toMatchObject({ kinds: ['Generated'], listed: [1] });
    story.send(ReviewMessage.PickedKind({ kind: 'Generated' }));
    expect(story.model).toMatchObject({ kinds: [], listed: [0, 1] });
  }),
);

const mixed = {
  ...review,
  files: ['src/a.ts', 'src/a.test.ts', 'docs/guide.md'].map((path, index) => ({
    path,
    status: 'M',
    first: index,
    pages: [1],
    group: 'code' as const,
    additions: 1,
    deletions: 0,
  })),
};

it.effect('regrouping keeps the open file and the filter, and is saved', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    story.resolve(ReadReview, ReviewMessage.LoadedReview({ review: mixed, grouping: 'kind' }));
    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    story.send(ReviewMessage.TypedName({ name: 'src' }));
    story.send(ReviewMessage.PickedGrouping({ grouping: 'folder' }));

    story
      .expectExact(SaveGrouping.make({ grouping: 'folder' }))
      .resolve(SaveGrouping, Component.noop);

    expect(story.model).toMatchObject({
      grouping: 'folder',
      order: [2, 1, 0],
      selected: 1,
      listed: [1, 0],
    });

    story.send(ReviewMessage.PickedGrouping({ grouping: 'kind' }));
    story.resolve(SaveGrouping, Component.noop);
    expect(story.model).toMatchObject({ grouping: 'kind', listed: [0, 1], selected: 1 });
  }),
);

it.effect('a review opened by folder starts at the first file in the tree', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    story.resolve(ReadReview, ReviewMessage.LoadedReview({ review: mixed, grouping: 'folder' }));
    expect(story.model).toMatchObject({ order: [2, 1, 0], selected: 2 });
  }),
);

it.effect('opening a file that the filter hides shows every file again', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, loaded);
    story.send(ReviewMessage.PickedKind({ kind: 'Generated' }));
    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    expect(story.model).toMatchObject({ kinds: ['Generated'], listed: [1], selected: 1 });
    story.send(ReviewMessage.ClickedFile({ index: 0 }));

    expect(story.model).toMatchObject({
      kinds: [],
      listed: [0, 1],
      selected: 0,
      act: 'jump',
      target: 0,
    });
  }),
);

it.effect('J and K follow the files listed, in their order, and stop at the ends', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const heading = scene.expect(HtmlLocator.role('heading', { level: 2 }));
    const folders = ReviewMessage.LoadedReview({ review: mixed, grouping: 'folder' });

    scene.resolve(ReadReview, folders).expectMount(ResizePanel());
    heading.toHaveText('docs/guide.mdModified');
    scene.fireDocument('keydown', { key: 'k' });
    heading.toHaveText('docs/guide.mdModified');
    scene.fireDocument('keydown', { key: 'j' });
    heading.toHaveText('src/a.test.tsModified');
    scene.fireDocument('keydown', { key: 'j' }).fireDocument('keydown', { key: 'j' });
    heading.toHaveText('src/a.tsModified');

    scene.childEmit(FileFilter, { _tag: 'TypedName', name: '.ts' });
    scene.fireDocument('keydown', { key: 'k' }).fireDocument('keydown', { key: 'k' });
    heading.toHaveText('src/a.test.tsModified');
  }),
);

it.effect('J leaves a closed file closed, and picking it opens it', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, loaded).send(ReviewMessage.PressedNextFile());
    expect(story.model).toMatchObject({ selected: 1, act: 'visit', target: 1, sequence: 1 });
    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    expect(story.model).toMatchObject({ selected: 1, act: 'jump', target: 1, sequence: 2 });
  }),
);

it.effect('J is ignored while typing and while a dialog is open', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel());
    scene.fireDocument('keydown', { key: 'j', editable: true }).expectIgnored();
    scene.fireDocument('keydown', { key: 'j', modal: true }).expectIgnored();
    scene.fireDocument('keydown', { key: 'j', ctrl: true }).expectIgnored();
  }),
);

it.effect('closing a file from its menu keeps the reviewer in place', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, loaded).send(ReviewMessage.ToggledFile({ index: 1 }));

    expect(story.model).toMatchObject({ selected: 0, act: 'toggle', target: 1, sequence: 1 });
  }),
);

it.effect('says when copying failed for a while, or until the next menu opens', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const alert = HtmlLocator.role('alert');

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel());
    scene.childEmit(DiffView, { _tag: 'FailedCopy' }).expect(alert).toHaveText('Could not copy');
    scene.resolve(WaitForNotice, ReviewMessage.CompletedNotice()).expect(alert).toBeAbsent();
    scene.childEmit(ActionMenu, { _tag: 'FailedCopy' }).expect(alert).toHaveText('Could not copy');
    scene.childEmit(ActionMenu, { _tag: 'OpenedMenu' }).expect(alert).toBeAbsent();
    scene.childEmit(DiffView, { _tag: 'FailedCopy' }).expect(alert).toExist();
    scene.childEmit(ActionMenu, { _tag: 'StartedCopy' }).expect(alert).toBeAbsent();
    scene.childEmit(DiffView, { _tag: 'FailedCopy' }).expect(alert).toExist();
    scene.childEmit(DiffView, { _tag: 'StartedCopy' }).expect(alert).toBeAbsent();
    scene.childEmit(DiffView, { _tag: 'FailedCopy' }).expect(alert).toExist();
    scene.resolve(WaitForNotice, ReviewMessage.CompletedNotice());
  }),
);
