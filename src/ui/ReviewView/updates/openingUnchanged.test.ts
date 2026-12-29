import { it } from '@effect/vitest';
import { Effect } from 'effect';
import type { View } from 'effect/ui';
import { HtmlScene } from 'effect/ui/html/testing';
import { Locator, Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { loaded, marks, review } from '../../../../tests/reviewStories.ts';
import { ResizePanel } from '../../../kit/controls/resizer.ts';
import { DividePanes, PaneKeys } from '../../beside/paneKeys.ts';
import { CommandMenu } from '../../CommandMenu/CommandMenu.ts';
import { hotkey, reloadKey } from '../../commands.ts';
import { DiffView } from '../../DiffView/DiffView.ts';
import { EnterBeside, EnterDrawn, FocusDiff } from '../browser.ts';
import { ReviewMessage } from '../definition.ts';
import { FindUnchanged, OpenUnchanged, ReadAgain, ReadReview, UseVersion } from '../host.ts';
import { ReviewViewNoDeps } from '../ReviewView.ts';

const moved = ReviewMessage.MovedFocus();
const path = 'lib/other.ts';

const file = {
  path,
  status: '=',
  group: 'code' as const,
  first: 9,
  pages: [4],
  additions: 0,
  deletions: 0,
};

const opened = ReviewMessage.OpenedUnchanged({ version: 0, path, file });

const reloaded = (files = review.files) =>
  ReviewMessage.LoadedAgain({
    version: 1,
    review: { ...review, files },
    marks,
    comments: { shown: [] },
  });

const used = ReviewMessage.UsedVersion();

const start = Effect.map(Story.make(ReviewViewNoDeps, {}), (story) =>
  story.resolve(ReadReview, loaded),
);

it.effect('typing a file name also finds files that the review leaves alone', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story
      .send(ReviewMessage.TypedFile({ query: 'oth' }))
      .resolve(FindUnchanged, ReviewMessage.FoundUnchanged({ version: 0, paths: [path] }));

    expect(story.model).toMatchObject({ foundUnchanged: [path], beside: { open: false } });

    // It can be a changed file in this version.
    story.send(ReviewMessage.FoundUnchanged({ version: 4, paths: ['late.ts'] }));
    expect(story.model).toMatchObject({ foundUnchanged: [path] });
  }),
);

it.effect('keeps what belongs to a file only for the version that it is from', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const related = { path: 'view.ts', paths: ['view.test.ts'] };

    story.send(ReviewMessage.FoundRelated({ version: 0, ...related }));
    expect(story.model).toMatchObject({ related });
    story.send(ReviewMessage.FoundRelated({ version: 4, path: 'view.ts', paths: ['late.ts'] }));
    expect(story.model).toMatchObject({ related });
  }),
);

it.effect('opens one beside the diff, which stays where it is, and reads it once', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.PickedUnchanged({ path }));
    story.resolve(EnterBeside, moved).resolve(OpenUnchanged, opened).resolve(EnterDrawn, moved);

    expect(story.model).toMatchObject({
      selected: 0,
      sequence: 0,
      beside: { open: true, place: { kind: 'unchanged', path } },
      unchanged: [{ path, file: { unchanged: true, first: 9 } }],
    });

    story.send(ReviewMessage.ShowedComments()).resolve(EnterBeside, moved);
    story.send(ReviewMessage.ReturnedBeside()).resolve(EnterBeside, moved);
    expect(story.model).toMatchObject({ beside: { place: { kind: 'unchanged', path } } });

    // Enter in it has no place in the diff to go to.
    story.send(ReviewMessage.PressedShowInDiff());
    expect(story.model).toMatchObject({ selected: 0, sequence: 0 });
  }),
);

it.effect('says why one cannot be shown, and leaves out an answer about another version', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const problem = 'This file is not text.';

    story.send(ReviewMessage.PickedUnchanged({ path })).resolve(EnterBeside, moved);
    story.resolve(OpenUnchanged, ReviewMessage.OpenedUnchanged({ version: 4, path, problem }));
    expect(story.model).toMatchObject({ unchanged: [] });

    story.send(ReviewMessage.OpenedUnchanged({ version: 0, path, problem }));
    story.resolve(EnterDrawn, moved);
    expect(story.model).toMatchObject({ unchanged: [{ path, problem }] });

    // The host can have been too slow, so showing it again tries again.
    story.send(ReviewMessage.PressedBeside()).resolve(FocusDiff, ReviewMessage.FocusedDiff());
    story.send(ReviewMessage.PressedBeside()).resolve(EnterBeside, moved);
    story.resolve(OpenUnchanged, opened).resolve(EnterDrawn, moved);
    expect(story.model).toMatchObject({ unchanged: [{ path, file: { first: 9 } }] });
  }),
);

/** What draws the file beside the diff. One with another key starts at the top, without the focus. */
const drawnBeside = (
  node: View.Node<unknown, unknown>,
): readonly View.Child<unknown, unknown>[] => {
  if ('component' in node) {
    return node.component === DiffView && node.key !== '' ? [node] : [];
  }

  return 'children' in node ? node.children.flatMap(drawnBeside) : [];
};

const [{ ctrl = false, meta = false } = {}] = hotkey(reloadKey, undefined);
const load = { key: 'r', ctrl, meta };

const startOpened = Effect.gen(function* () {
  const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

  scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
  scene.childEmit(CommandMenu, { _tag: 'PickedUnchanged', path });
  scene.expectMount(PaneKeys({})).expectMount(DividePanes({ share: 1 }));
  scene.resolve(EnterBeside, moved).resolve(OpenUnchanged, opened).resolve(EnterDrawn, moved);

  return scene;
});

it.effect('one beside the diff stays on screen over a load until it is read again', () =>
  Effect.gen(function* () {
    const scene = yield* startOpened;
    const [before] = drawnBeside(scene.view);
    const older = { props: { version: 0, files: [{ path, first: 9 }] } };

    expect(before).toMatchObject(older);
    scene.fireDocument('keydown', load).resolve(ReadAgain, reloaded());
    // Its pages have other numbers in the newer version.
    expect(drawnBeside(scene.view)).toMatchObject([{ key: before?.key, ...older }]);

    const again = ReviewMessage.OpenedUnchanged({ version: 1, path, file: { ...file, first: 12 } });

    scene.resolve(UseVersion, used).expectExact(OpenUnchanged.make({ version: 1, path }));
    scene.resolve(OpenUnchanged, again).resolve(EnterDrawn, moved);

    expect(drawnBeside(scene.view)).toMatchObject([
      { key: before?.key, props: { version: 1, files: [{ path, first: 12 }] } },
    ]);
  }),
);

it.effect('one beside the diff stays on screen over a load that has changes of it', () =>
  Effect.gen(function* () {
    const scene = yield* startOpened;
    const [before] = drawnBeside(scene.view);
    const files = [...review.files, { ...file, status: 'M' }];

    scene.fireDocument('keydown', load).resolve(ReadAgain, reloaded(files));

    expect(drawnBeside(scene.view)).toMatchObject([
      { key: before?.key, props: { version: 1, listed: [2] } },
    ]);

    scene.resolve(UseVersion, used);
  }),
);

it.effect('one that was not read again after a load is not shown as it was before', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const other = { ...file, path: 'lib/last.ts' };

    story.send(ReviewMessage.PickedUnchanged({ path })).resolve(EnterBeside, moved);
    story.resolve(OpenUnchanged, opened).resolve(EnterDrawn, moved);
    story.send(ReviewMessage.RequestedLoad()).resolve(ReadAgain, reloaded());
    story.resolve(UseVersion, used);

    // The reader opens another one first, which takes the place of the read.
    story.send(ReviewMessage.PickedUnchanged({ path: other.path })).resolve(EnterBeside, moved);

    story.resolve(
      OpenUnchanged,
      ReviewMessage.OpenedUnchanged({ version: 1, path: other.path, file: other }),
    );

    story.resolve(EnterDrawn, moved);
    expect(story.model).toMatchObject({ unchanged: [{ path: other.path }] });

    story.send(ReviewMessage.ReturnedBeside()).resolve(EnterBeside, moved);
    story.expectExact(OpenUnchanged.make({ version: 1, path }));

    story
      .resolve(OpenUnchanged, ReviewMessage.OpenedUnchanged({ version: 1, path, file }))
      .resolve(EnterDrawn, moved);
  }),
);

it.effect('going to other lines of the file beside the diff moves it again', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.PickedUnchanged({ path, lines: [4, 6] })).resolve(EnterBeside, moved);

    expect(story.model).toMatchObject({
      beside: { act: 'line', lines: { side: 'right', line: 4, to: 6 } },
    });

    const before = story.model.state === 'ready' ? story.model.beside.sequence : 0;

    story.send(ReviewMessage.PickedUnchanged({ path, lines: [9, 9] })).resolve(EnterBeside, moved);

    expect(story.model).toMatchObject({
      beside: { act: 'line', lines: { line: 9, to: 9 }, sequence: before + 1 },
    });

    story.resolve(OpenUnchanged, ReviewMessage.OpenedUnchanged({ version: 0, path }));
    story.resolve(EnterDrawn, moved);
  }),
);

it.effect.each([
  ['its code', opened],
  ['why it cannot be read', ReviewMessage.OpenedUnchanged({ version: 0, path, problem: 'Gone.' })],
] as const)('the area is marked as loading until it shows %s', ([, answer]) =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const loading = Locator.attr('data-loading', '');

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.childEmit(CommandMenu, { _tag: 'PickedUnchanged', path });
    scene.expectMount(PaneKeys({})).expectMount(DividePanes({ share: 1 }));
    scene.resolve(EnterBeside, moved);
    scene.expect(loading).toHaveCount(1);
    scene.resolve(OpenUnchanged, answer).resolve(EnterDrawn, moved);
    scene.expect(loading).toBeAbsent();
  }),
);
