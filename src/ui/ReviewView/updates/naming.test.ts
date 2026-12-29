import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { Story } from 'effect/ui/testing';
import { expect, test } from 'vitest';

import { answer as searched, foundLine, loaded } from '../../../../tests/reviewStories.ts';
import type { NamePlaces } from '../../../core/review.ts';
import {
  EnterBeside,
  EnterDrawn,
  EnterSearch,
  FocusDiff,
  ReadMatchRow,
  ShowRow,
} from '../browser.ts';
import { ReviewMessage } from '../definition.ts';
import { FindName, OpenUnchanged, ReadReview, SearchText } from '../host.ts';
import { nameIn, nameInMatch } from '../names/answers.ts';
import { ReviewViewNoDeps } from '../ReviewView.ts';

const moved = ReviewMessage.MovedFocus();
const at = { path: 'one.ts', side: 'after', line: 3, character: 4 } as const;
const span = { start: 4, end: 7, excerpt: ['', 'run', '();'] as const };

const place = (path: string, line: number, file?: number) => ({
  ...(file === undefined ? {} : { file }),
  path,
  line,
  ...span,
});

const listOf = (...places: ReturnType<typeof place>[]) => ({ total: places.length, places });

const found: typeof NamePlaces.Type = {
  name: 'run',
  definitions: listOf(place('lib/run.ts', 8)),
  uses: listOf(place('one.ts', 3, 0), place('one.ts', 90, 0)),
  unknown: { total: 21, places: [place('far.ts', 1)] },
  tooLong: 0,
  otherLanguages: 0,
};

const start = Effect.map(Story.make(ReviewViewNoDeps, {}), (story) =>
  story.resolve(ReadReview, loaded),
);

const answer = (by: string, version = 0) => ReviewMessage.FoundName({ version, by, found });

const listed = Effect.map(start, (story) =>
  story
    .send(ReviewMessage.AskedName({ at }))
    .resolve(EnterBeside, moved)
    .resolve(FindName, answer('name 0'))
    .resolve(EnterDrawn, moved),
);

it.effect('lists where a name is defined and used, and the diff goes only to a chosen place', () =>
  Effect.gen(function* () {
    const story = yield* listed;

    expect(story.model).toMatchObject({
      sequence: 0,
      beside: { open: true, place: { kind: 'names', by: 'name 0' } },
      names: [{ state: 'found', listsUnknown: false }],
    });

    story.send(ReviewMessage.ClickedNamedPlace({ row: 2 }));

    expect(story.model).toMatchObject({
      selected: 0,
      act: 'leave',
      line: { side: 'right', line: 90, opens: true },
      beside: { open: true, place: { kind: 'names' } },
      names: [{ row: 2 }],
    });

    story.send(ReviewMessage.WentBackInDiff());
    expect(story.model).toMatchObject({ act: 'return', beside: { back: [] } });
  }),
);

it.effect('a file outside the change takes the place of the list, which Back returns to', () =>
  Effect.gen(function* () {
    const story = yield* listed;
    const failed = { version: 0, path: 'lib/run.ts', problem: 'Gone.' };

    story.send(ReviewMessage.ClickedNamedPlace({ row: 0 }));
    story.resolve(EnterBeside, moved).resolve(OpenUnchanged, ReviewMessage.OpenedUnchanged(failed));
    story.resolve(EnterDrawn, moved);

    expect(story.model).toMatchObject({
      sequence: 0,
      beside: {
        act: 'line',
        place: { kind: 'unchanged', path: 'lib/run.ts' },
        named: { line: 8, start: 4, end: 7 },
      },
    });

    story.send(ReviewMessage.ReturnedBeside()).resolve(EnterBeside, moved);

    expect(story.model).toMatchObject({
      beside: { place: { kind: 'names' }, named: undefined },
      names: [{ row: 0 }],
    });
  }),
);

it.effect('goes back from one name to the name before it', () =>
  Effect.gen(function* () {
    const story = yield* listed;

    // The same name again must not take another step to go back from.
    story.send(ReviewMessage.AskedName({ at })).resolve(EnterBeside, moved);
    expect(story.model).toMatchObject({ beside: { back: [] } });

    story.send(ReviewMessage.AskedName({ at: { ...at, line: 9 } })).resolve(EnterBeside, moved);
    expect(story.model).toMatchObject({ names: [{ state: 'found' }, { state: 'asked' }] });

    // An answer that comes late is still the one to its own question.
    story.keepPending(FindName).send(ReviewMessage.ReturnedBeside()).resolve(EnterBeside, moved);
    story.resolve(FindName, answer('name 1')).resolve(EnterDrawn, moved);

    expect(story.model).toMatchObject({
      beside: { place: { by: 'name 0' } },
      names: [{ state: 'found' }, { state: 'found' }],
    });

    story.send(ReviewMessage.AskedName({ at: undefined })).resolve(EnterBeside, moved);
    expect(story.model).toMatchObject({ names: [{ by: 'name 0' }, { state: 'nothing' }] });
  }),
);

it.effect('the key brings back the list that it closed, with the row and one step back', () =>
  Effect.gen(function* () {
    const story = yield* listed;
    const kept = { beside: { open: true, back: [] }, names: [{ by: 'name 0', row: 2 }] };

    story.send(ReviewMessage.ClickedNamedPlace({ row: 2 })).send(ReviewMessage.WentBackInDiff());

    // The diff asks about the place that the reader went to, or about none.
    for (const again of [{ ...at, line: 90 }, undefined]) {
      story.send(ReviewMessage.PressedNameBeside());
      story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
      story.send(ReviewMessage.AskedName({ at: again })).resolve(EnterBeside, moved);

      expect(story.model).toMatchObject(kept);
    }
  }),
);

it.effect('the key does not bring back a list once the reader went on', () =>
  Effect.gen(function* () {
    const story = yield* listed;

    story.send(ReviewMessage.PressedNameBeside());
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    story.send(ReviewMessage.AskedName({ at: undefined, wentOn: true }));
    story.resolve(EnterBeside, moved);

    expect(story.model).toMatchObject({
      beside: { place: { by: 'name 1' } },
      names: [{ by: 'name 0' }, { by: 'name 1', state: 'nothing' }],
    });
  }),
);

it.effect('asks about the first name in the match that the reader is at', () => {
  const files = [{ path: 'one.ts' }];
  const line = { ...foundLine(0, 3), starts: [2, 20], excerpt: ['', '(run', ''] as const };

  return Effect.sync(() => {
    expect(nameInMatch(files, line, 0)).toMatchObject({ character: 3 });
    expect(nameInMatch(files, line, 1)).toMatchObject({ character: 21 });
  });
});

it.effect('leaves out an answer about another version, and says why there is none', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const failed = ReviewMessage.FailedName({ version: 0, by: 'name 0', message: 'No space.' });

    story.send(ReviewMessage.AskedName({ at })).resolve(EnterBeside, moved);
    story.keepPending(FindName).send(answer('name 0', 7));
    expect(story.model).toMatchObject({ names: [{ state: 'asked' }] });

    story.resolve(FindName, failed);
    expect(story.model).toMatchObject({ names: [{ state: 'failed', problem: 'No space.' }] });

    // Asking again tries again, in the same place.
    story.send(ReviewMessage.AskedName({ at })).resolve(EnterBeside, moved);
    story.resolve(FindName, answer('name 0')).resolve(EnterDrawn, moved);
    expect(story.model).toMatchObject({ names: [{ state: 'found' }], beside: { back: [] } });
  }),
);

it.effect('the key asks about the line that the reader is on in the list of a search', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.PressedSearch({ again: false, selected: 'run' }));
    story.resolve(EnterSearch, moved).resolve(SearchText, searched('run', [foundLine(0, 3)]));
    story.send(ReviewMessage.PressedNameBeside());
    story.resolve(ReadMatchRow, ReviewMessage.AskedMatch({ row: 0 }));
    expect(story.model).toMatchObject({ names: [{ at: { ...at, character: 5 } }] });
    story.resolve(EnterBeside, moved).resolve(FindName, answer('name 1'));
    story.resolve(EnterDrawn, moved);

    expect(story.model).toMatchObject({
      beside: { place: { kind: 'names' }, back: [{ kind: 'search' }] },
    });
  }),
);

it.effect('the search comes back at the line that the key asked about', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const lines = [foundLine(0, 3, 2), foundLine(0, 5), foundLine(0, 9)];

    const step = () => {
      story.send(ReviewMessage.SteppedMatch({ back: false }));
      story.resolve(FocusDiff, ReviewMessage.FocusedDiff()).resolve(ShowRow, moved);
    };

    const askAt = (row: number, by: string) => {
      story.send(ReviewMessage.PressedNameBeside());
      story.resolve(ReadMatchRow, ReviewMessage.AskedMatch({ row }));
      story.resolve(EnterBeside, moved).resolve(FindName, answer(by)).resolve(EnterDrawn, moved);
      story.send(ReviewMessage.ReturnedBeside()).resolve(EnterBeside, moved);
    };

    story.send(ReviewMessage.PressedSearch({ again: false, selected: 'run' }));
    story.resolve(EnterSearch, moved).resolve(SearchText, searched('run', lines));
    step();
    step();

    askAt(0, 'name 1');
    expect(story.model).toMatchObject({ beside: { place: { kind: 'search' } }, at: 1 });

    askAt(2, 'name 3');
    expect(story.model).toMatchObject({ beside: { place: { kind: 'search' } }, at: 3 });

    // The diff was not there yet, so the next match is this one.
    step();
    expect(story.model).toMatchObject({ at: 3, act: 'match' });
  }),
);

it.effect('the key closes the list from inside it, and asks in a file beside the diff', () =>
  Effect.gen(function* () {
    const story = yield* listed;

    story.send(ReviewMessage.ToggledUnknown());
    expect(story.model).toMatchObject({ names: [{ listsUnknown: true }] });

    story
      .send(ReviewMessage.PressedNameBeside())
      .resolve(FocusDiff, ReviewMessage.FocusedDiff())
      .send(ReviewMessage.OpenedBeside({ index: 1 }))
      .resolve(EnterBeside, moved)
      .send(ReviewMessage.PressedNameBeside());

    expect(story.model).toMatchObject({ act: 'visit', beside: { open: true, act: 'name' } });
  }),
);

test('a name in the code of a deleted file is looked up in the version that has it', () => {
  const spot = { index: 0, side: 'right', line: 3, character: 4 } as const;

  expect(nameIn([{ path: 'a.ts', status: 'D' }], spot)?.side).toBe('before');
  expect(nameIn([{ path: 'a.ts', status: 'M' }], spot)?.side).toBe('after');
});

it.effect('visits the passing line and asks separately about the supplied definition', () =>
  Effect.gen(function* () {
    const story = yield* start;

    const supplied = {
      ...found,
      definitions: listOf(place('one.ts', 7, 0)),
      passedIn: listOf(place('one.ts', 8, 0)),
    };

    story
      .send(ReviewMessage.AskedName({ at }))
      .resolve(EnterBeside, moved)
      .resolve(FindName, ReviewMessage.FoundName({ version: 0, by: 'name 0', found: supplied }))
      .resolve(EnterDrawn, moved)
      .send(ReviewMessage.ClickedNamedPlace({ row: 1 }));

    expect(story.model).toMatchObject({ line: { line: 8 } });

    story.send(ReviewMessage.AskedName({ at: { ...at, line: 7 } }));

    expect(story.model).toMatchObject({ names: [{ state: 'found' }, { state: 'asked' }] });

    story
      .resolve(EnterBeside, moved)
      .resolve(FindName, answer('name 1'))
      .resolve(EnterDrawn, moved);
  }),
);
