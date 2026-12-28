import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import {
  answer,
  foundLine,
  loaded,
  mixed,
  startTextSearch,
} from '../../../../../tests/reviewStories.ts';
import {
  CopyPlace,
  EnterBeside,
  EnterDrawn,
  EnterSearch,
  ReadPlaceRow,
  WaitForNotice,
} from '../../browser.ts';
import { ReviewMessage } from '../../definition.ts';
import {
  OpenUnchanged,
  ReadCommentCode,
  ReadPlaces,
  ReadReview,
  SaveComments,
  SearchText,
} from '../../host.ts';
import { ReviewViewNoDeps } from '../../ReviewView.ts';

const start = Effect.map(Story.make(ReviewViewNoDeps, {}), (story) =>
  story.resolve(ReadReview, loaded),
);

const covered = { lines: { old: [], new: [[3, 3] as const] }, under: 'new' as const };
const place = { index: 0, path: 'one.ts', status: 'M', covered };
const code = { old: [], new: [['three();']] };
const passed = ReviewMessage.CompletedNotice();

it.effect('says what was copied, until the next key', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.PressedCopyPlace());
    expect(story.model).toMatchObject({ act: 'copyPlace' });

    story
      .send(ReviewMessage.FoundPlaces({ version: 0, places: [place], by: 'diff' }))
      .resolve(ReadPlaces, ReviewMessage.ReadPlaces({ version: 0, read: [{ place, code }] }))
      .resolve(CopyPlace, ReviewMessage.CopiedPlace({ name: 'one.ts:3' }));

    expect(story.model).toMatchObject({ told: 'Copied one.ts:3' });
    story.send(ReviewMessage.PassedNotice({ told: 'Copied one.ts:3' }));
    expect(story.model).toMatchObject({ told: undefined });
    story.resolve(WaitForNotice, passed);
  }),
);

it.effect('says so when there is nothing to copy', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.PressedCopyPlace());
    story.send(ReviewMessage.FoundPlaces({ version: 0, places: [], by: 'diff' }));
    expect(story.model).toMatchObject({ told: 'Nothing to copy here.' });
    story.resolve(WaitForNotice, passed);
    expect(story.model).toMatchObject({ told: undefined });

    story.send(ReviewMessage.PressedCopyComments());
    expect(story.model).toMatchObject({ told: 'No comments to copy.' });
    story.resolve(WaitForNotice, passed);
  }),
);

it.effect('code that was read before newer changes were loaded is not copied', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.PressedCopyPlace());
    story.send(ReviewMessage.FoundPlaces({ version: 7, places: [place], by: 'diff' }));
    story.resolve(ReadPlaces, ReviewMessage.ReadPlaces({ version: 7, read: [{ place, code }] }));
    expect(story.model).toMatchObject({ copyFailed: true, told: undefined });
    story.resolve(WaitForNotice, passed);
  }),
);

it.effect('copies the match that has the focus, or else the current one', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');
    story.send(ReviewMessage.PressedSearch({ again: false, selected: 'retry', returns: false }));
    story.resolve(EnterSearch, ReviewMessage.MovedFocus());

    const removed = { ...foundLine(2, 5), kind: 'removed' as const };

    story.resolve(SearchText, answer('retry', [foundLine(0, 30), removed]));
    story.send(ReviewMessage.PressedCopyPlaceBeside());
    story.resolve(ReadPlaceRow, ReviewMessage.AskedPlaceRow({ row: 1 }));

    expect(story.model).toMatchObject({ sequence: 0 });

    const old = { lines: { old: [[5, 5] as const], new: [] }, under: 'old' as const };
    const { path, status } = mixed.files[2] ?? {};

    story.expectExact(
      ReadPlaces.make({
        version: 0,
        places: [{ index: 2, path: path ?? '', status: status ?? '', covered: old }],
      }),
    );

    story.resolve(ReadPlaces, ReviewMessage.FailedCopy());
    story.resolve(WaitForNotice, passed);
    story.send(ReviewMessage.AskedPlaceRow({}));

    const first = mixed.files[0];
    const added = { lines: { old: [], new: [[30, 30] as const] }, under: 'new' as const };

    story.expectExact(
      ReadPlaces.make({
        version: 0,
        places: [
          {
            index: 0,
            path: first?.path ?? '',
            status: first?.status ?? '',
            covered: added,
          },
        ],
      }),
    );

    story.resolve(ReadPlaces, ReviewMessage.FailedCopy());
    story.resolve(WaitForNotice, passed);
  }),
);

it.effect('copies the comment that the list is at, without counting it as handed over', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const comment = { kind: 'lines' as const, id: 'a', index: 0, text: 'Why?', ...covered };

    const saved = [{ id: comment.id, target: comment.id, text: comment.text }];

    story
      .send(ReviewMessage.ChangedComment({ comment }))
      .resolve(SaveComments, ReviewMessage.SavedComments({ saved }));

    story.send(ReviewMessage.ShowedComments());
    story.resolve(EnterBeside, ReviewMessage.MovedFocus());
    story.send(ReviewMessage.PressedCopyPlaceBeside());

    const about = { ...place, comment: 'a' };

    story.expectExact(ReadPlaces.make({ version: 0, places: [about] }));

    story.resolve(
      ReadPlaces,
      ReviewMessage.ReadPlaces({ version: 0, read: [{ place: about, code }] }),
    );

    story.expectExact(
      CopyPlace.make({
        name: 'the comment',
        text: '`one.ts:3`\n\n```ts\nthree();\n```\n\n> Why?\n',
      }),
    );

    story.resolve(CopyPlace, ReviewMessage.CopiedPlace({ name: 'the comment' }));
    story.expectExact(WaitForNotice.make({}));
    story.resolve(WaitForNotice, passed);
  }),
);

it.effect('a slow read never replaces a later copy', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const comment = { kind: 'file' as const, id: 'a', index: 0, text: 'Why?' };

    const saved = [{ id: comment.id, target: comment.id, text: comment.text }];

    story
      .send(ReviewMessage.ChangedComment({ comment }))
      .resolve(SaveComments, ReviewMessage.SavedComments({ saved }));

    story.send(ReviewMessage.PressedCopyPlace());
    story.send(ReviewMessage.FoundPlaces({ version: 0, places: [place], by: 'diff' }));
    story.send(ReviewMessage.PressedCopyComments());
    story.resolve(ReadPlaces, ReviewMessage.ReadPlaces({ version: 0, read: [{ place, code }] }));
    story.expectExact(ReadCommentCode.make({ version: 0, comments: [] }));

    story.send(ReviewMessage.PressedCopyPlace());
    story.resolve(ReadCommentCode, ReviewMessage.ReadCode({ version: 0, code: [] }));
    story.expectExact();

    // A comment on a file has no code to read, so it is copied at once.
    story.send(ReviewMessage.FoundPlaces({ version: 0, places: [place], by: 'diff' }));
    story.send(ReviewMessage.ShowedComments()).resolve(EnterBeside, ReviewMessage.MovedFocus());
    story.send(ReviewMessage.PressedCopyPlaceBeside());
    story.resolve(CopyPlace, ReviewMessage.CopiedPlace({ name: 'the comment' }));
    story.resolve(ReadPlaces, ReviewMessage.FailedPlaces());
    story.send(ReviewMessage.FoundPlaces({ version: 0, places: [place], by: 'diff' }));
    expect(story.model).toMatchObject({ copyFailed: false, told: 'Copied the comment' });
    story.resolve(WaitForNotice, passed);
  }),
);

it.effect('copies the places in several files as one text', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const other = { ...place, index: 1, path: 'two.ts' };
    const places = [place, other];

    story.send(ReviewMessage.PressedCopyPlace());
    story.send(ReviewMessage.FoundPlaces({ version: 0, places, by: 'diff' }));

    const read = places.map((one) => ({ place: one, code }));

    story.resolve(ReadPlaces, ReviewMessage.ReadPlaces({ version: 0, read }));

    const quoted = '\n\n```ts\nthree();\n```\n\n';

    story.expectExact(
      CopyPlace.make({ name: '2 places', text: `\`one.ts:3\`${quoted}\`two.ts:3\`${quoted}` }),
    );

    story.resolve(CopyPlace, ReviewMessage.FailedCopy());
    story.send(ReviewMessage.CopiedPlace({ name: 'one.ts:3' }));
    expect(story.model).toMatchObject({ copyFailed: false, told: 'Copied one.ts:3' });
    story.resolve(WaitForNotice, passed);
  }),
);

it.effect('a file beside the diff that cannot be read has nothing to copy', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const failed = { version: 0, path: 'logo.bin', problem: 'Not text.' };

    story.send(ReviewMessage.PickedUnchanged({ path: 'logo.bin' }));
    story.resolve(EnterBeside, ReviewMessage.MovedFocus());
    story.resolve(OpenUnchanged, ReviewMessage.OpenedUnchanged(failed));
    story.resolve(EnterDrawn, ReviewMessage.MovedFocus());
    story.send(ReviewMessage.PressedCopyPlaceBeside());
    expect(story.model).toMatchObject({ told: 'Nothing to copy here.' });
    story.resolve(WaitForNotice, passed);
  }),
);
