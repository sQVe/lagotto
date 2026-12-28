import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import {
  answer as searched,
  choices,
  foundLine,
  loaded,
  marks,
  mixed,
  startTextSearch,
} from '../../../../../tests/reviewStories.ts';
import type { NamePlaces, ShownComment } from '../../../../core/review.ts';
import { EnterBeside, EnterDrawn, EnterSearch, FocusDiff, ShowRow } from '../../browser.ts';
import { ReviewMessage } from '../../definition.ts';
import { FindName, OpenUnchanged, ReadReview, SaveMarks, SearchText } from '../../host.ts';
import { ReviewViewNoDeps } from '../../ReviewView.ts';

const moved = ReviewMessage.MovedFocus();
const focused = ReviewMessage.FocusedDiff();
const next = ReviewMessage.PressedPlace({ back: false });
const previous = ReviewMessage.PressedPlace({ back: true });

const noList = 'No list to go through. Press D or Ctrl+F first.';

const start = Effect.map(Story.make(ReviewViewNoDeps, {}), (story) =>
  story.resolve(ReadReview, loaded),
);

const at = { path: 'one.ts', side: 'after', line: 3, character: 4 } as const;
const span = { start: 4, end: 7, excerpt: ['', 'run', '();'] as const };

const inFile = (line: number) => ({ file: 0, path: 'one.ts', line, ...span });
const outside = (path: string) => ({ path, line: 8, ...span });

const found: typeof NamePlaces.Type = {
  name: 'run',
  definitions: { total: 1, places: [inFile(3)] },
  uses: { total: 2, places: [outside('lib/run.ts'), inFile(90)] },
  unknown: { total: 21, places: [outside('far.ts')] },
  tooLong: 0,
  otherLanguages: 0,
};

const listed = Effect.map(start, (story) =>
  story
    .send(ReviewMessage.AskedName({ at }))
    .resolve(EnterBeside, moved)
    .resolve(FindName, ReviewMessage.FoundName({ version: 0, by: 'name 0', found }))
    .resolve(EnterDrawn, moved),
);

it.effect('says how to get a list when there is none', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(next);

    expect(story.model).toMatchObject({
      told: noList,
      beside: { open: false },
      sequence: 0,
    });
  }),
);

it.effect('goes through the matches of a search, round and round', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');
    const lines = [foundLine(0, 3), foundLine(1, 4)];

    story.resolve(SearchText, searched('retry', lines));
    story.send(ReviewMessage.PressedSearch({ again: false, selected: 'retry' }));
    story.resolve(EnterSearch, moved);

    for (const [match, selected] of [
      [0, 0],
      [1, 1],
      [0, 0],
    ] as const) {
      story.send(next).resolve(FocusDiff, focused).resolve(ShowRow, moved);
      expect(story.model).toMatchObject({ at: match, atMatch: true, selected });
    }

    story.send(previous).resolve(FocusDiff, focused).resolve(ShowRow, moved);
    expect(story.model).toMatchObject({ at: 1, selected: 1 });

    story.send(ReviewMessage.WentBackInDiff());
    expect(story.model).toMatchObject({ act: 'return', selected: 0, beside: { back: [] } });
  }),
);

it.effect('waits for the answer to what was typed', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');

    story.send(ReviewMessage.PressedSearch({ again: false, selected: 'retry' }));
    story.resolve(EnterSearch, moved);
    story.send(next);
    expect(story.model).toMatchObject({ sequence: 0, told: undefined });
    story.resolve(SearchText, searched('retry', []));
    story.send(next);
    expect(story.model).toMatchObject({ told: noList });
  }),
);

it.effect('goes through definition and uses, also in a file that did not change', () =>
  Effect.gen(function* () {
    const story = yield* listed;
    const failed = { version: 0, path: 'lib/run.ts', problem: 'Gone.' };

    story.send(next).resolve(FocusDiff, focused).resolve(ShowRow, moved);
    expect(story.model).toMatchObject({ names: [{ row: 0 }], act: 'leave', line: { line: 3 } });

    story.send(next).resolve(EnterBeside, moved);
    story.resolve(OpenUnchanged, ReviewMessage.OpenedUnchanged(failed)).resolve(EnterDrawn, moved);

    expect(story.model).toMatchObject({
      names: [{ row: 1 }],
      beside: { place: { kind: 'unchanged', path: 'lib/run.ts' }, act: 'line' },
    });

    story.send(next).resolve(FocusDiff, focused).resolve(ShowRow, moved);

    expect(story.model).toMatchObject({
      names: [{ row: 2 }],
      act: 'line',
      line: { line: 90 },
      beside: { open: true, place: { kind: 'names' }, back: [{ kind: 'diff', by: 'name 0' }] },
    });

    // The possible uses are folded, so the list ends here.
    story.send(next);
    expect(story.model).toMatchObject({ names: [{ row: 2 }], told: 'End of the list.' });

    // The key that says it again also ends what was said before.
    story.send(next).send(ReviewMessage.PassedNotice({ told: 'End of the list.' }));
    expect(story.model).toMatchObject({ told: 'End of the list.\u00A0' });

    // One step back undoes them all.
    story.send(ReviewMessage.WentBackInDiff());
    expect(story.model).toMatchObject({ act: 'return', beside: { back: [] } });
  }),
);

it.effect('a held N says once that the list ends', () =>
  Effect.gen(function* () {
    const story = yield* listed;
    const held = ReviewMessage.HeldPlaceKey({ back: true });

    story.send(next).resolve(FocusDiff, focused).resolve(ShowRow, moved);
    story.send(held).send(held).send(held);
    expect(story.model).toMatchObject({ names: [{ row: 0 }], told: 'Start of the list.' });
    story.send(ReviewMessage.PassedNotice({ told: 'Start of the list.' })).send(held);
    expect(story.model).toMatchObject({ told: 'Start of the list.' });
  }),
);

it.effect('stops at the start of the list', () =>
  Effect.gen(function* () {
    const story = yield* listed;

    story.send(next).resolve(FocusDiff, focused).resolve(ShowRow, moved);
    story.send(previous);
    expect(story.model).toMatchObject({ names: [{ row: 0 }], told: 'Start of the list.' });
  }),
);

it.effect('first shows a closed list again, while the diff stays', () =>
  Effect.gen(function* () {
    const story = yield* listed;

    story.send(next).resolve(FocusDiff, focused).resolve(ShowRow, moved);
    story.send(ReviewMessage.ClosedBeside()).resolve(FocusDiff, focused);

    const before = story.model.state === 'ready' ? story.model.sequence : -1;

    story.send(next).resolve(ShowRow, moved);

    expect(story.model).toMatchObject({
      sequence: before,
      names: [{ row: 0 }],
      beside: { open: true, place: { kind: 'names' } },
    });
  }),
);

const idOf = (index: number | undefined) => ['a', 'b', 'c'][index ?? 0];

const comment = (id: string, index: number): typeof ShownComment.Type => ({
  kind: 'file',
  id,
  index,
  path: mixed.files[index]?.path ?? '',
  text: 'Text.',
});

const withComments = Effect.map(Story.make(ReviewViewNoDeps, {}), (story) => {
  const shown = [
    { kind: 'review' as const, id: 'whole', text: 'All.' },
    comment('a', 0),
    comment('b', 1),
    comment('c', 2),
  ];

  return story.resolve(
    ReadReview,
    ReviewMessage.LoadedReview({
      comments: { shown },
      repositories: [],
      review: mixed,
      marks,
      choices: choices('kind'),
    }),
  );
});

it.effect('goes through the comments from the current file on, with one step back', () =>
  Effect.gen(function* () {
    const story = yield* withComments;
    const [first, second] = story.model.state === 'ready' ? story.model.order : [];

    story.send(ReviewMessage.ShowedComments()).resolve(EnterBeside, moved);
    story.send(next).resolve(FocusDiff, focused).resolve(ShowRow, moved);
    expect(story.model).toMatchObject({ selected: first, beside: { place: { at: idOf(first) } } });

    story.send(next).resolve(FocusDiff, focused).resolve(ShowRow, moved);

    expect(story.model).toMatchObject({
      selected: second,
      beside: { place: { at: idOf(second) } },
    });

    story.send(ReviewMessage.WentBackInDiff());
    expect(story.model).toMatchObject({ selected: first, beside: { back: [] } });
  }),
);

it.effect('opens the comments at the current file and goes there first', () =>
  Effect.gen(function* () {
    const story = yield* withComments;
    const last = story.model.state === 'ready' ? story.model.order.at(-1) : undefined;

    story.send(ReviewMessage.PickedFile({ index: last ?? 0 })).resolve(FocusDiff, focused);
    story.send(ReviewMessage.ShowedComments()).resolve(EnterBeside, moved);
    expect(story.model).toMatchObject({ beside: { place: { at: idOf(last) } } });

    story.send(next).resolve(FocusDiff, focused).resolve(ShowRow, moved);
    expect(story.model).toMatchObject({ selected: last, beside: { place: { at: idOf(last) } } });

    story.send(next);
    expect(story.model).toMatchObject({ told: 'End of the list.' });
    expect(story.model).toMatchObject({ selected: last });
  }),
);

it.effect('shows hidden comments first, at the file that it then goes to', () =>
  Effect.gen(function* () {
    const story = yield* withComments;
    const last = story.model.state === 'ready' ? story.model.order.at(-1) : undefined;

    story
      .send(ReviewMessage.PickedFile({ index: last ?? 0 }))
      .resolve(FocusDiff, focused)
      .send(next)
      .resolve(ShowRow, moved);

    expect(story.model).toMatchObject({ beside: { open: true, place: { at: idOf(last) } } });

    story.send(next).resolve(FocusDiff, focused).resolve(ShowRow, moved);
    expect(story.model).toMatchObject({ selected: last, beside: { place: { at: idOf(last) } } });
  }),
);

it.effect('stays at a place that Space marked, until the reader goes on', () =>
  Effect.gen(function* () {
    const story = yield* listed;

    const staysNow = () =>
      story.model.state === 'ready' && story.model.placed === story.model.sequence;

    expect(staysNow()).toBe(false);
    story.send(next).resolve(FocusDiff, focused).resolve(ShowRow, moved);
    expect(staysNow()).toBe(true);

    const lines = { old: [], new: [[3, 3] as const] };

    story.send(
      ReviewMessage.MarkedLines({ picked: [{ index: 0, lines }], viewed: true, go: true }),
    );

    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [] }));

    expect(staysNow()).toBe(true);

    // Also when Space comes from the menu.
    story.send(ReviewMessage.PickedLines());
    expect(staysNow()).toBe(true);

    // What only reads or comments on the place leaves the reader there.
    for (const message of [
      ReviewMessage.PressedCopyPlace(),
      ReviewMessage.CopiedSelection(),
      ReviewMessage.PressedName(),
      ReviewMessage.PickedEditor({}),
      ReviewMessage.PressedCenter(),
      ReviewMessage.PressedComment(),
    ]) {
      story.send(message);
      expect(staysNow()).toBe(true);
    }

    story.send(ReviewMessage.PressedNextChange());
    expect(staysNow()).toBe(false);
  }),
);

it.effect('says so when the place has no change to mark', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.FoundNoChange());
    expect(story.model).toMatchObject({ told: 'No change to mark here.' });
  }),
);

it.effect('steps both ways over the passing line and skips folded possible uses', () =>
  Effect.gen(function* () {
    const story = yield* start;

    const answer = {
      ...found,
      passedIn: { total: 1, places: [inFile(8)] },
      uses: { total: 1, places: [inFile(9)] },
    };

    story
      .send(ReviewMessage.AskedName({ at }))
      .resolve(EnterBeside, moved)
      .resolve(FindName, ReviewMessage.FoundName({ version: 0, by: 'name 0', found: answer }))
      .resolve(EnterDrawn, moved);

    for (const [step, line] of [
      [next, 3],
      [next, 8],
      [next, 9],
      [previous, 8],
      [next, 9],
    ] as const) {
      story.send(step).resolve(FocusDiff, focused).resolve(ShowRow, moved);
      expect(story.model).toMatchObject({ line: { line } });
    }

    story.send(next);
    expect(story.model).toMatchObject({ told: 'End of the list.' });
    story.send(ReviewMessage.PassedNotice({ told: 'End of the list.' }));
    expect(story.model).toMatchObject({ told: undefined });
  }),
);
