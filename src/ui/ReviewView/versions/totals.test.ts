import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { choices, foundSince, loaded, marks, review } from '../../../../tests/reviewStories.ts';
import { noLines } from '../../../core/lineRanges.ts';
import type { ReviewFile } from '../../../core/review.ts';
import { ReviewMessage } from '../definition.ts';
import type { Ready } from '../definition.ts';
import { ReadReview, SaveChoices, ShowLoaded, UseVersion } from '../host.ts';
import { ReviewViewNoDeps } from '../ReviewView.ts';
import { totalsOf } from './totals.ts';

type File = typeof ReviewFile.Type;

const file = (path: string, additions: number, own: Partial<File> = {}): File => ({
  path,
  status: 'M',
  first: 0,
  pages: [1],
  group: 'code',
  additions,
  deletions: 1,
  ...own,
});

const quiet: NonNullable<File['quiet']> = {
  first: 1,
  pages: [1],
  additions: 3,
  deletions: 0,
  shown: noLines,
  all: noLines,
  starts: { quiet: [], whole: [] },
};

const both = [file('a.ts', 10, { quiet }), file('b.test.ts', 20, { group: 'tests' })];
const whole = [...both, file('c.ts', 40)];
const edited = [both[1], file('a.ts', 5, { quiet: { ...quiet, additions: 2 } })];
const files = edited.filter((one) => one !== undefined);

const startWith = Effect.fnUntraced(function* (branch: readonly File[]) {
  const story = yield* Story.make(ReviewViewNoDeps, {});
  const opened = { ...loaded, review: { ...review, files: branch }, choices: choices('folder') };

  story
    .resolve(ReadReview, ReviewMessage.LoadedReview(opened))
    .send(foundSince({ files: files.map((one) => ({ ...one, isAll: false })) }));

  const totals = () => totalsOf(story.model as Ready);

  const turn = (version: number, view: 'whole' | 'since') => {
    const shown = view === 'since' ? { since: 1, files } : { files: branch };
    const next = { ...review, ...shown };

    story.send(ReviewMessage.PickedView({ view }));

    story.resolve(
      ShowLoaded,
      ReviewMessage.LoadedAgain({ version, review: next, marks, comments: { shown: [] } }),
    );

    story.resolve(UseVersion, ReviewMessage.UsedVersion());
  };

  return { story, totals, turn };
});

const start = startWith(whole);

it.effect('adds up what the headers of the files say, in the view that is not open too', () =>
  Effect.gen(function* () {
    const { totals, turn } = yield* start;

    const expected = {
      whole: { files: 3, additions: 63, deletions: 2 },
      since: { files: 2, additions: 22, deletions: 1 },
    };

    expect(totals()).toEqual(expected);
    turn(1, 'since');
    expect(totals()).toEqual(expected);
    turn(2, 'whole');
    expect(totals()).toEqual(expected);
  }),
);

it.effect('follows the filter and the whitespace changes that the reader shows', () =>
  Effect.gen(function* () {
    const { story, totals, turn } = yield* start;

    story.send(ReviewMessage.PickedKind({ kind: 'Code' }));

    const expected = {
      whole: { files: 2, additions: 43, deletions: 1 },
      since: { files: 1, additions: 2, deletions: 0 },
    };

    expect(totals()).toEqual(expected);
    turn(1, 'since');
    expect(totals()).toEqual(expected);
    turn(2, 'whole');

    story.send(ReviewMessage.ToggledWhitespace({ index: 0 }));
    expect(totals().whole).toEqual({ files: 2, additions: 50, deletions: 2 });
    expect(totals().since).toEqual({ files: 1, additions: 5, deletions: 1 });

    story.send(ReviewMessage.PickedChoices({ changes: { hideWhitespace: false } }));
    story.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: { hideWhitespace: false } }));
    expect(totals().since).toEqual({ files: 1, additions: 5, deletions: 1 });
  }),
);

it.effect('follows whitespace changes shown among the edits, and keeps them shown', () =>
  Effect.gen(function* () {
    const { story, totals, turn } = yield* start;

    turn(1, 'since');
    story.send(ReviewMessage.ToggledWhitespace({ index: 1 }));

    const expected = {
      whole: { files: 3, additions: 70, deletions: 3 },
      since: { files: 2, additions: 25, deletions: 2 },
    };

    expect(totals()).toEqual(expected);
    turn(2, 'whole');
    expect(totals()).toEqual(expected);
  }),
);

it.effect('follows a search by name and the selected files', () =>
  Effect.gen(function* () {
    const { story, totals, turn } = yield* start;

    story.send(ReviewMessage.TypedQuery({ query: 'test' }));
    expect(totals()).toMatchObject({ whole: { files: 1 }, since: { files: 1, additions: 20 } });
    story.send(ReviewMessage.TypedQuery({ query: '' }));
    story.send(ReviewMessage.ToggledFiles({ files: [0, 2] }));

    const expected = {
      whole: { files: 2, additions: 43, deletions: 1 },
      since: { files: 1, additions: 2, deletions: 0 },
    };

    expect(totals()).toEqual(expected);
    turn(1, 'since');
    expect(totals()).toEqual(expected);
    turn(2, 'whole');
    story.send(ReviewMessage.PickedOnly({ index: 2 }));
    expect(totals()).toMatchObject({ whole: { files: 1 }, since: { files: 2 } });
  }),
);

it.effect('counts no edits when only a file that shows for its comment is selected', () =>
  Effect.gen(function* () {
    const comment = { id: 'one', kind: 'file', index: 2, path: 'c.ts', text: 'Why?' } as const;
    const untracked = file('c.ts', 40, { status: '?' });

    const sinceOf = Effect.fnUntraced(function* (
      own: Partial<File>,
      comments: Ready['comments'],
      more: readonly File[] = [],
    ) {
      const { story } = yield* startWith([...both, file('c.ts', 40, own), ...more]);

      story.send(ReviewMessage.PickedOnly({ index: 2 }));

      return totalsOf({ ...(story.model as Ready), comments }).since;
    });

    expect(yield* sinceOf({}, [])).toMatchObject({ files: 2 });
    expect(yield* sinceOf({}, [comment])).toEqual({ files: 0, additions: 0, deletions: 0 });
    expect(yield* sinceOf({ status: 'D' }, [comment])).toMatchObject({ files: 0 });
    // The edits show no file that Git stopped tracking for its comment.
    expect(yield* sinceOf({ status: 'D' }, [comment], [untracked])).toMatchObject({ files: 2 });
  }),
);
