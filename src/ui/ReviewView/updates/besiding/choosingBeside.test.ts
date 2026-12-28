import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { answer, loaded, marks, review } from '../../../../../tests/reviewStories.ts';
import { EnterBeside, FocusDiff, WaitForNotice } from '../../browser.ts';
import { ReviewMessage } from '../../definition.ts';
import { FindName, ReadAgain, ReadReview, SearchText, UseVersion } from '../../host.ts';
import { ReviewViewNoDeps } from '../../ReviewView.ts';
import { PressPastMenu, ReadBesideLetter } from './choosingBeside.ts';

const moved = ReviewMessage.MovedFocus();
const focused = ReviewMessage.FocusedDiff();
const at = { path: 'one.ts', side: 'after', line: 3, character: 4 } as const;

const pick = (kind: 'comments' | 'search' | 'names' | 'file') =>
  ReviewMessage.PickedBeside({ kind });

const start = Effect.map(Story.make(ReviewViewNoDeps, {}), (story) =>
  story.resolve(ReadReview, loaded).send(ReviewMessage.PressedBesideMenu()),
);

it.effect('the list closes with its own key, and with a choice that opens the area', () =>
  Effect.gen(function* () {
    const story = yield* start;

    expect(story.model).toMatchObject({ besideMenu: true, beside: { open: false } });
    // The letter that opened it closes it.
    story.resolve(ReadBesideLetter, ReviewMessage.ClosedBesideMenu());
    expect(story.model).toMatchObject({ besideMenu: false, beside: { open: false } });

    story
      .send(ReviewMessage.PressedBesideMenu())
      .send(pick('comments'))
      .resolve(EnterBeside, moved);

    expect(story.model).toMatchObject({
      besideMenu: false,
      beside: { open: true, place: { kind: 'comments' } },
    });
  }),
);

it.effect('a hotkey for another list closes this one, and is pressed again after it', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.resolve(ReadBesideLetter, ReviewMessage.PressedPastBesideMenu({ key: 'k' }));
    expect(story.model).toMatchObject({ besideMenu: false });
    story.expectExact(PressPastMenu.make({ key: 'k' })).resolve(PressPastMenu, moved);
  }),
);

it.effect('what was never there cannot be chosen, and the list stays open', () =>
  Effect.gen(function* () {
    const story = yield* start;

    for (const kind of ['search', 'names', 'file'] as const) {
      story.send(pick(kind));
      expect(story.model).toMatchObject({ besideMenu: true, beside: { open: false } });
    }

    story.send(ReviewMessage.ClosedBesideMenu());
  }),
);

it.effect('a name, a file and a search show again after something else and a closed area', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const named = { by: 'name 0', at, state: 'failed', problem: 'Gone.' };

    story
      .send(ReviewMessage.AskedName({ at }))
      .resolve(EnterBeside, moved)
      .resolve(FindName, ReviewMessage.FailedName({ version: 0, by: 'name 0', message: 'Gone.' }));

    story.send(ReviewMessage.ClosedBeside()).resolve(FocusDiff, focused);
    story.send(ReviewMessage.OpenedBeside({ index: 1 })).resolve(EnterBeside, moved);
    story.send(ReviewMessage.ClosedBeside()).resolve(FocusDiff, focused);
    story.send(ReviewMessage.ShowedComments()).resolve(EnterBeside, moved);
    story.send(ReviewMessage.TypedText({ text: 'retry' })).resolve(SearchText, answer('retry', []));

    // Asking where there is no name leaves the last one.
    story.send(ReviewMessage.AskedName({ at: undefined })).resolve(EnterBeside, moved);
    story.send(ReviewMessage.PressedBeside()).resolve(FocusDiff, focused);
    story.send(ReviewMessage.PressedBeside()).resolve(EnterBeside, moved);
    expect(story.model).toMatchObject({ names: [named, { state: 'nothing' }] });

    story.send(pick('file')).resolve(EnterBeside, moved);
    expect(story.model).toMatchObject({ beside: { place: { kind: 'file', index: 1 } } });

    // An answer that failed is asked for again.
    story.send(pick('names')).resolve(EnterBeside, moved).keepPending(FindName);
    expect(story.model).toMatchObject({ beside: { place: { kind: 'names', by: 'name 0' } } });

    story.resolve(FindName, ReviewMessage.FailedName({ version: 0, by: 'name 0', message: '' }));

    story.send(pick('search')).resolve(EnterBeside, moved);
    expect(story.model).toMatchObject({ text: 'retry', beside: { place: { kind: 'search' } } });
  }),
);

it.effect('after a load the last file follows its new number, and is gone with the file', () =>
  Effect.gen(function* () {
    const story = yield* start;

    const reload = (version: number, files: typeof review.files) =>
      story
        .send(ReviewMessage.RequestedLoad())
        .resolve(
          ReadAgain,
          ReviewMessage.LoadedAgain({
            version,
            review: { ...review, files },
            marks,
            comments: { shown: [] },
          }),
        )
        .resolve(UseVersion, ReviewMessage.UsedVersion());

    story.send(ReviewMessage.OpenedBeside({ index: 1 })).resolve(EnterBeside, moved);
    story.send(ReviewMessage.ShowedComments()).resolve(EnterBeside, moved);

    reload(1, review.files.slice(1));
    story.send(pick('file')).resolve(EnterBeside, moved);
    expect(story.model).toMatchObject({ beside: { place: { kind: 'file', index: 0 } } });

    story.send(ReviewMessage.ShowedComments()).resolve(EnterBeside, moved);
    reload(2, review.files.slice(0, 1));
    story.resolve(WaitForNotice, ReviewMessage.CompletedNotice());
    story.send(ReviewMessage.PressedBesideMenu()).send(pick('file'));

    expect(story.model).toMatchObject({
      besideMenu: true,
      beside: { place: { kind: 'comments' } },
    });

    story.send(ReviewMessage.ClosedBesideMenu());
  }),
);

it.effect.each([
  ['the same branch', review, []],
  ['another branch', { ...review, folder: '/work/other', branch: 'other' }, [FocusDiff]],
] as const)(
  'a load of %s closes the list, so that its letters are free again',
  ([, next, focusing]) =>
    Effect.gen(function* () {
      const story = yield* start;

      story.send(ReviewMessage.RequestedLoad());

      story
        .resolve(
          ReadAgain,
          ReviewMessage.LoadedAgain({ version: 1, review: next, marks, comments: { shown: [] } }),
        )
        .resolve(UseVersion, ReviewMessage.UsedVersion());

      expect(story.model).toMatchObject({ version: 1, besideMenu: false });

      for (const command of focusing) {
        story.resolve(command, focused);
      }

      story.expectNone();
    }),
);
