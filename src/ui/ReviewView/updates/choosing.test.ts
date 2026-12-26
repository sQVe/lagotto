import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import {
  choices,
  loaded,
  marks,
  mixed,
  pick,
  review,
  saved,
} from '../../../../tests/reviewStories.ts';
import type { ChoiceChanges } from '../../../core/choices/choices.ts';
import { ResizePanel } from '../../../kit/controls/resizer.ts';
import { FileTree } from '../../../kit/FileTree/FileTree.ts';
import { CommandMenu } from '../../CommandMenu/CommandMenu.ts';
import { commands, hotkey } from '../../commands.ts';
import { FileFilter } from '../../FileFilter.ts';
import { ViewMenu } from '../../ViewMenu.ts';
import { KeepFocus, LeaveSidebar } from '../browser.ts';
import { ReviewMessage } from '../definition.ts';
import { ReadReview, SaveChoices } from '../host.ts';
import { ReviewViewNoDeps } from '../ReviewView.ts';

it.effect('regrouping keeps the open file and the filter, and is saved', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({
        comments: { shown: [] },
        repositories: [],
        review: mixed,
        marks,
        choices: choices('kind'),
      }),
    );

    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    story.send(ReviewMessage.TypedQuery({ query: 'src' }));
    story.send(ReviewMessage.PickedChoices({ changes: { grouping: 'folder' } }));

    story
      .expectExact(SaveChoices.make({ changes: { grouping: 'folder' } }))
      .resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: { grouping: 'folder' } }));

    expect(story.model).toMatchObject({
      choices: { grouping: 'folder', rendered: true },
      order: [2, 1, 0],
      selected: 1,
      listed: [1, 0],
    });

    story.send(ReviewMessage.PickedChoices({ changes: { grouping: 'kind' } }));
    story.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: { grouping: 'kind' } }));

    expect(story.model).toMatchObject({
      choices: { grouping: 'kind' },
      listed: [0, 1],
      selected: 1,
    });
  }),
);

it.effect('opens the saved Markdown default and reports a failed save', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const alert = HtmlLocator.role('alert');

    const source = ReviewMessage.LoadedReview({
      comments: { shown: [] },
      repositories: [],
      review,
      marks,
      choices: { ...choices('kind'), rendered: false },
    });

    scene.resolve(ReadReview, source).expectMount(ResizePanel({}));
    scene.childEmit(CommandMenu, { _tag: 'PickedRendered', rendered: true });
    scene.expectExact(SaveChoices.make({ changes: { rendered: true } }));

    scene.resolve(
      SaveChoices,
      ReviewMessage.FailedSave({ changes: { rendered: true }, message: 'Disk full' }),
    );

    scene.expect(alert).toHaveText('Disk full');
    scene.click('Close').expect(alert).toBeAbsent();
  }),
);

it.effect('says what is wrong with the saved choices until a save replaces them', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const alert = HtmlLocator.role('alert');

    const damaged = ReviewMessage.LoadedReview({
      comments: { shown: [] },
      repositories: [],
      review,
      marks,
      choices: choices('folder'),
      problem: 'Damaged',
    });

    scene.resolve(ReadReview, damaged).expectMount(ResizePanel({}));
    scene.expect(alert).toHaveText('Damaged');
    scene.childEmit(CommandMenu, { _tag: 'PickedGrouping', grouping: 'kind' });
    scene.expect(alert).toHaveText('Damaged');

    scene
      .resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: { grouping: 'kind' } }))
      .expect(alert)
      .toBeAbsent();
  }),
);

it.effect('starts with the saved width and saves a new one without moving the files', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    const wide = ReviewMessage.LoadedReview({
      comments: { shown: [] },
      repositories: [],
      review,
      marks,
      choices: { ...choices('kind'), filesWidth: 320 },
    });

    scene.resolve(ReadReview, wide).expectMount(ResizePanel({ width: 320 }));
    scene.mounted(ResizePanel, { width: 400 }).expectMount(ResizePanel({ width: 400 }));
    scene.expectExact(SaveChoices.make({ changes: { filesWidth: 400 } }));
    scene.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: { filesWidth: 400 } }));
  }),
);

const failed = (changes: typeof ChoiceChanges.Type) =>
  ReviewMessage.FailedSave({ changes, message: 'Disk full' });

it.effect('saves a choice that failed together with the next one', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const both = { grouping: 'folder', filesWidth: 400 } as const;

    story.resolve(ReadReview, loaded).send(pick({ grouping: 'folder' }));
    story.resolve(SaveChoices, failed({ grouping: 'folder' }));
    story.send(pick({ filesWidth: 400 }));
    story.expectExact(SaveChoices.make({ changes: both }));
    expect(story.model).toMatchObject({ problem: 'Disk full' });
    story.resolve(SaveChoices, saved(both));
    expect(story.model).toMatchObject({ choices: both, unsaved: {}, problem: undefined });
  }),
);

it.effect('sends each choice at once, without those still being saved', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const grouping = SaveChoices.make({ changes: { grouping: 'folder' } });
    const width = SaveChoices.make({ changes: { filesWidth: 300 } });

    story.resolve(ReadReview, loaded).send(pick({ grouping: 'folder' }));
    story.keepPending(SaveChoices).send(pick({ filesWidth: 300 }));
    story.expectExact(grouping, width);
    story.resolve(grouping, failed({ grouping: 'folder' }));
    story.resolve(width, saved({ filesWidth: 300 }));

    expect(story.model).toMatchObject({
      unsaved: { grouping: 'folder' },
      problem: 'Disk full',
    });
  }),
);

it.effect('remembers the newest choice when an earlier or a later save of it fails', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const wide = SaveChoices.make({ changes: { filesWidth: 400 } });
    const narrower = SaveChoices.make({ changes: { filesWidth: 300 } });

    story.resolve(ReadReview, loaded).send(pick({ filesWidth: 400 }));
    story.keepPending(SaveChoices).send(pick({ filesWidth: 300 }));
    story.resolve(wide, failed({ filesWidth: 400 }));
    expect(story.model).toMatchObject({ unsaved: { filesWidth: 300 } });
    story.resolve(narrower, saved({ filesWidth: 300 }));
    expect(story.model).toMatchObject({ unsaved: {}, problem: undefined });

    story.send(pick({ filesWidth: 400 }));
    story.keepPending(SaveChoices).send(pick({ filesWidth: 300 }));
    story.resolve(wide, saved({ filesWidth: 400 }));
    story.resolve(narrower, failed({ filesWidth: 300 }));
    expect(story.model).toMatchObject({ unsaved: { filesWidth: 300 }, problem: 'Disk full' });
  }),
);

const add = (...patterns: string[]) => ({
  alsoElsewhere: { [loaded.review.repository]: patterns },
});

it.effect('keeps adding a pattern that failed, unless it is no longer in the list', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    const docs = add('docs/');
    const lock = add('*.yaml');

    story.resolve(ReadReview, loaded).send(pick({ hideAlso: ['docs/'] }));
    story.keepPending(SaveChoices).send(pick({ hideAlso: ['*.yaml'] }));
    story.resolve(SaveChoices.make({ changes: docs }), failed(docs));
    story.resolve(SaveChoices.make({ changes: lock }), saved(lock));

    expect(story.model).toMatchObject({
      choices: { hide: 'docs/, *.yaml' },
      unsaved: docs,
      problem: 'Disk full',
    });

    story.send(pick({ wrap: false }));
    story.resolve(SaveChoices, failed({ ...docs, wrap: false }));
    story.send(pick({ hideAlso: ['*.yaml'] }));

    const all = { ...add('docs/', '*.yaml'), wrap: false };

    story.expectExact(SaveChoices.make({ changes: all }));
    story.keepPending(SaveChoices).send(pick({ hide: '*.yaml' }));
    const replaced = { elsewhere: { [loaded.review.repository]: '*.yaml' } };
    story.resolve(SaveChoices.make({ changes: replaced }), saved(replaced));
    story.resolve(SaveChoices.make({ changes: all }), failed(all));

    expect(story.model).toMatchObject({
      choices: { hide: '*.yaml' },
      unsaved: { ...lock, wrap: false },
    });
  }),
);

it.effect('saves the layout picked in either menu', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));

    for (const layout of ['unified', 'split', 'automatic'] as const) {
      for (const menu of [ViewMenu, CommandMenu]) {
        scene.childEmit(menu, { _tag: 'PickedLayout', layout });
        scene.expectExact(SaveChoices.make({ changes: { layout } }));
        scene.resolve(SaveChoices, saved({ layout }));
      }
    }
  }),
);

it.effect('draws the picked layout in place, and knows which one is drawn', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, loaded).send(ReviewMessage.ChangedLayout({ layout: 'unified' }));
    expect(story.model).toMatchObject({ choices: { layout: 'automatic' }, drawn: 'unified' });
    story.send(pick({ layout: 'split' }));
    story.resolve(SaveChoices, saved({ layout: 'split' }));
    expect(story.model).toMatchObject({ choices: { layout: 'split' }, selected: 0, sequence: 0 });
  }),
);

it.effect('saves whether long lines wrap, from either menu', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));

    for (const menu of [ViewMenu, CommandMenu]) {
      for (const wrap of [false, true]) {
        scene.childEmit(menu, { _tag: 'PickedWrap', wrap });
        scene.expectExact(SaveChoices.make({ changes: { wrap } }));
        scene.resolve(SaveChoices, saved({ wrap }));
      }
    }
  }),
);

it.effect('saves whether whitespace changes hide, from either menu', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));

    for (const menu of [ViewMenu, CommandMenu]) {
      for (const hide of [false, true]) {
        scene.childEmit(menu, { _tag: 'PickedWhitespace', hide });
        scene.expectExact(SaveChoices.make({ changes: { hideWhitespace: hide } }));
        scene.resolve(SaveChoices, saved({ hideWhitespace: hide }));
      }
    }
  }),
);

it.effect('closes and opens the sidebar, and saves it', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const closed = { sidebar: false };
    const hidden = HtmlLocator.role('button', { name: 'Show sidebar, topic against main' });
    const [{ ctrl = false, meta = false } = {}] = hotkey(commands.sidebar, undefined);

    const opened = () => {
      scene.resolve(KeepFocus, ReviewMessage.MovedFocus());
      scene.expectExact(SaveChoices.make({ changes: { sidebar: true } }));
      scene.resolve(SaveChoices, saved({ sidebar: true }));
    };

    const left = () => {
      scene.expectExact(SaveChoices.make({ changes: closed }), LeaveSidebar.make({}));
      scene.resolve(SaveChoices, saved(closed));
      scene.resolve(LeaveSidebar, ReviewMessage.LeftSidebar());
    };

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.expect(hidden).toBeAbsent();

    scene
      .fireDocument('keydown', { key: 'B', ctrl, meta, shift: true, editable: true })
      .expectHandled();

    left();
    scene.click(hidden);
    opened();
    scene.expect(hidden).toBeAbsent();
    scene.childEmit(CommandMenu, { _tag: 'PickedSidebar' });
    left();
    scene.childEmit(CommandMenu, { _tag: 'PickedSidebar' });
    opened();
    scene.mounted(ResizePanel, { open: false });
    left();
    scene.mounted(ResizePanel, { open: true });
    opened();
  }),
);

it.effect('the button of a closed sidebar says how many files a filter shows', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    const closed = ReviewMessage.LoadedReview({
      comments: { shown: [] },
      repositories: [],
      review,
      marks,
      choices: { ...choices('kind'), sidebar: false },
    });

    const shows = 'Show sidebar, topic against main';

    scene.resolve(ReadReview, closed).expectMount(ResizePanel({}));
    scene.childEmit(CommandMenu, { _tag: 'PickedKind', kind: 'Generated' });

    const counted = HtmlLocator.role('button', { name: shows + ', 1 of 2 files shown' });

    scene.expect(counted).toHaveAttribute('data-marked', '');
    scene.childEmit(CommandMenu, { _tag: 'PickedAll' });
    scene.resolve(KeepFocus, ReviewMessage.MovedFocus());

    const plain = HtmlLocator.role('button', { name: shows });

    scene.expect(plain).toHaveAttribute('data-marked', false);
    scene.childEmit(FileFilter, { _tag: 'TypedQuery', query: 'n' });
    scene.expect(plain).toHaveAttribute('data-marked', false);
    scene.childEmit(FileTree, { _tag: 'ToggledFiles', files: [0] });
    scene.expect(counted).toHaveAttribute('data-marked', '');
  }),
);
