import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { loaded } from '../../../../tests/reviewStories.ts';
import type { Marks, Review } from '../../../core/review.ts';
import { KeepFocus } from '../browser.ts';
import { ReviewMessage } from '../definition.ts';
import { FindBases, ReadAgain, ReadReview, SaveMarks, ShowLoaded, UseVersion } from '../host.ts';
import { ReviewViewNoDeps } from '../ReviewView.ts';

const { review, marks } = loaded;
const { folder, repository, branch, base } = review;
const name = 'feat/parent';
const picked = ReviewMessage.PickedBase({ name });
const usual = ReviewMessage.PickedBase({ name: null });
const used = ReviewMessage.UsedVersion();

const start = Effect.map(Story.make(ReviewViewNoDeps, {}), (story) =>
  story.resolve(ReadReview, loaded),
);

const against = (
  version: number,
  more: Partial<typeof Review.Type>,
  now: typeof Marks.Type = marks,
) =>
  ReviewMessage.LoadedAgain({
    version,
    review: { ...review, id: 'load ' + version, ...more },
    marks: now,
    comments: { shown: [] },
  });

it.effect('loads the review against another branch and keeps the old one until then', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story
      .send(picked)
      .expectExact(ReadAgain.make({ version: 1, folder, base: { repository, branch, name } }));

    expect(story.model).toMatchObject({ review: { base }, reached: 'Loading changes…' });

    const [file] = review.files;
    const added = file ? [{ ...file, path: 'new.ts' }] : [];

    const next = against(1, {
      base: name,
      defaultBase: base,
      files: [...review.files, ...added],
    });

    story.resolve(ReadAgain, next).resolve(UseVersion, used);
    story.resolve(KeepFocus, ReviewMessage.MovedFocus());

    expect(story.model).toMatchObject({
      review: { base: name },
      load: { step: 'none', version: 1 },
      reached: 'Compared with ' + name,
      // The reader did not miss an edit.
      updated: [],
      baseNotice: undefined,
    });

    // The next plain load compares with the same branch, which the host remembers.
    story.send(ReviewMessage.RequestedLoad()).expectExact(ReadAgain.make({ version: 2, folder }));
    story.resolve(ReadAgain, next);
  }),
);

it.effect('picks again while a pick loads, and does nothing for the branch on screen', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(usual);
    expect(story.model).toMatchObject({ load: { step: 'none', version: 0 } });

    story.send(picked).send(usual);
    expect(story.model).toMatchObject({ load: { step: 'reading', version: 2 } });
    story.resolve(ReadAgain, against(2, {})).resolve(UseVersion, used);
    expect(story.model).toMatchObject({ review: { base }, load: { step: 'none' } });
  }),
);

it.effect('keeps the review when the other branch cannot be read', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(picked);
    story.resolve(ReadAgain, ReviewMessage.FailedLoad({ version: 1, message: 'No.' }));
    expect(story.model).toMatchObject({ review: { base }, loadProblem: 'No.' });

    story.send(ReviewMessage.RequestedLoad()).expectExact(ReadAgain.make({ version: 2, folder }));
    story.resolve(ReadAgain, against(2, {})).resolve(UseVersion, used);
  }),
);

it.effect('says why the review is against the default branch again, until that is closed', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.RequestedLoad());

    story
      .resolve(ReadAgain, against(1, { leftBase: { name, isMerged: true } }))
      .resolve(UseVersion, used);

    const said = name + ' is in ' + base + ' now, so this compares with ' + base + '.';

    expect(story.model).toMatchObject({ baseNotice: said, reached: said });
    story.send(ReviewMessage.ClosedBaseNotice());
    expect(story.model).toMatchObject({ baseNotice: undefined });
  }),
);

it.effect('asks for the picked branch again after a mark that cannot be saved', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const saves = [{ index: 0, viewed: true }];
    const asked = { repository, branch, name };

    story.send(ReviewMessage.ToggledViewed({ index: 0 }));
    story.keepPending(SaveMarks).send(picked);
    story.resolve(SaveMarks, ReviewMessage.FailedMarks({ marks: saves, message: 'Disk full' }));
    expect(story.model).toMatchObject({ review: { base }, load: { step: 'none' } });

    story.send(ReviewMessage.RequestedLoad());
    story.expectExact(ReadAgain.make({ version: 1, folder, base: asked }));
    story.resolve(ReadAgain, against(1, {})).resolve(UseVersion, used);
  }),
);

it.effect('says why it stays with the parent when another branch has nothing in common', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const now = { base: name, defaultBase: base };

    story.send(ReviewMessage.PickedBase({ name: 'old' }));
    story.resolve(ReadAgain, against(1, { ...now, leftBase: { name: 'old', isMerged: true } }));
    story.resolve(UseVersion, used).resolve(KeepFocus, ReviewMessage.MovedFocus());

    expect(story.model).toMatchObject({
      baseNotice: 'old is in ' + base + ' now, so this compares with ' + name + '.',
    });
  }),
);

it.effect('says why the base is another one when a mark came before the answer', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const left = against(1, { leftBase: { name, isMerged: true } });

    const saved = [{ index: 0, viewed: true }];
    const next = { base: 'fix/other', defaultBase: base };

    // Another load starts when the mark is saved.
    const leave = (load: typeof ReviewMessage.Type) => {
      story.send(ReviewMessage.RequestedLoad()).send(ReviewMessage.ToggledViewed({ index: 0 }));
      story.keepPending(SaveMarks).send(load);
      story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: saved }));
    };

    leave(left);
    story.resolve(ReadAgain, against(2, {})).resolve(UseVersion, used);

    expect(story.model).toMatchObject({
      baseNotice: name + ' is in ' + base + ' now, so this compares with ' + base + '.',
    });

    story.send(ReviewMessage.RequestedLoad());
    story.resolve(ReadAgain, against(3, {})).resolve(UseVersion, used);
    expect(story.model).toMatchObject({ baseNotice: undefined });

    // A pick is about something else.
    leave(against(4, { leftBase: { name, isMerged: true } }));
    story.send(ReviewMessage.PickedBase({ name: 'fix/other' }));
    story.resolve(ReadAgain, against(6, next)).resolve(UseVersion, used);
    story.resolve(KeepFocus, ReviewMessage.MovedFocus());
    expect(story.model).toMatchObject({ baseNotice: undefined });

    // Also when the old answer comes after it.
    story.send(ReviewMessage.RequestedLoad()).send(ReviewMessage.ToggledViewed({ index: 0 }));
    story.keepPending(SaveMarks).send(ReviewMessage.PickedBase({ name }));
    story.keepPending(SaveMarks).send(against(7, { leftBase: { name: 'old', isMerged: true } }));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: saved }));
    story.resolve(ReadAgain, against(8, { base: name, defaultBase: base }));
    story.resolve(UseVersion, used).resolve(KeepFocus, ReviewMessage.MovedFocus());
    expect(story.model).toMatchObject({ review: { base: name }, baseNotice: undefined });
  }),
);

it.effect('forgets the list when the first branches are others', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const parent = { name, files: 1 };
    const bases = { parent, default: { name: base, files: 2 }, others: ['fix/other'] };
    const compared = { base: name, defaultBase: base };

    story.send(ReviewMessage.OpenedBases());
    story.resolve(FindBases, ReviewMessage.FoundBases({ bases }));
    story.send(picked).resolve(ReadAgain, against(1, compared));
    story.resolve(UseVersion, used).resolve(KeepFocus, ReviewMessage.MovedFocus());
    expect(story.model).toMatchObject({ bases });

    story.send(ReviewMessage.PickedBase({ name: 'fix/other' }));
    story.resolve(ReadAgain, against(2, { ...compared, base: 'fix/other' }));
    story.resolve(UseVersion, used).resolve(KeepFocus, ReviewMessage.MovedFocus());
    expect(story.model).toMatchObject({ bases: undefined });
    // The list can be open.
    story.resolve(FindBases, ReviewMessage.FoundBases({ bases }));
    expect(story.model).toMatchObject({ bases });
  }),
);

it.effect('compares the branch that is checked out now, also with the same base', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const newer = { branch: 'fix/now', files: [], added: 0 };
    const bases = { default: { name: base, files: 2 }, others: [name] };

    story.send(ReviewMessage.OpenedBases());
    story.resolve(FindBases, ReviewMessage.FoundBases({ bases }));

    story.send(ReviewMessage.LookedAgain({ version: 0, found: newer }));
    expect(story.model).toMatchObject({ bases: undefined });
    story.resolve(FindBases, ReviewMessage.FoundBases({ bases }));

    // Back on the first one, the list is another again.
    story.send(ReviewMessage.LookedAgain({ version: 0, found: { files: [], added: 0 } }));
    expect(story.model).toMatchObject({ bases: undefined, newer: undefined });
    story.resolve(FindBases, ReviewMessage.FoundBases({ bases }));

    story.send(ReviewMessage.LookedAgain({ version: 0, found: newer }));
    story.resolve(FindBases, ReviewMessage.FoundBases({ bases }));
    story.send(usual);

    story.expectExact(
      ReadAgain.make({ version: 1, folder, base: { repository, branch: 'fix/now', name: null } }),
    );

    story.resolve(ReadAgain, against(1, {})).resolve(UseVersion, used);
  }),
);

it.effect('lists the branches again when others are checked out before the list arrives', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const newer = { branch: 'fix/now', files: [], added: 0 };
    const bases = { default: { name: base, files: 2 }, others: [name] };
    const found = ReviewMessage.LookedAgain({ version: 0, found: newer });

    story.send(found).expectNone();
    story.send(ReviewMessage.LookedAgain({ version: 0, found: { files: [], added: 0 } }));

    story.send(ReviewMessage.OpenedBases()).send(found).expectExact(FindBases.make({}));
    // The first list was of the branch before.
    expect(story.current.interrupted).toHaveLength(1);
    story.resolve(FindBases, ReviewMessage.FoundBases({ bases }));
    story.send(found).expectNone();
  }),
);

it.effect('lists the branches each time the list opens, or says why it cannot', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const bases = { default: { name: base, files: 2 }, others: [name] };

    story.send(ReviewMessage.OpenedBases());
    story.resolve(FindBases, ReviewMessage.FailedBases({ message: 'No.' }));
    expect(story.model).toMatchObject({ basesProblem: 'No.' });

    story.send(ReviewMessage.OpenedBases());
    story.resolve(FindBases, ReviewMessage.FoundBases({ bases }));
    expect(story.model).toMatchObject({ bases, basesProblem: undefined });
  }),
);

it.effect('loads another base from the edits, and does not say again which branch was left', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const leftBase = { name: 'old', isMerged: true };
    const isOpen = { id: 'load 1', leftBase };

    story.send(ReviewMessage.RequestedLoad());
    story.resolve(ReadAgain, against(1, isOpen)).resolve(UseVersion, used);
    story.send(ReviewMessage.ClosedBaseNotice());
    story.send(ReviewMessage.FoundSince({ version: 1, opened: 1, when: '14:20', edits: 2 }));
    story.send(ReviewMessage.PressedSince());
    story.expectExact(ShowLoaded.make({ version: 2, id: 'load 1', view: 'since' }));
    story.resolve(ShowLoaded, against(2, { ...isOpen, since: 1 })).resolve(UseVersion, used);
    expect(story.model).toMatchObject({ baseNotice: undefined });

    story.send(picked);
    story.expectExact(ReadAgain.make({ version: 3, folder, base: { repository, branch, name } }));
    story.resolve(ReadAgain, against(3, { base: name, defaultBase: base }));
    story.resolve(KeepFocus, ReviewMessage.MovedFocus()).resolve(UseVersion, used);
    expect(story.model).toMatchObject({ since: undefined, reached: 'Compared with ' + name });
  }),
);

it.effect('still says which branch was left after another view was shown', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const left = against(1, { id: 'left', leftBase: { name, isMerged: true } });
    const saved = [{ index: 0, viewed: true }];

    story.send(ReviewMessage.FoundSince({ version: 0, opened: 1, when: '14:20', edits: 2 }));
    story.send(ReviewMessage.RequestedLoad()).send(ReviewMessage.ToggledViewed({ index: 0 }));
    story.keepPending(SaveMarks).send(left);
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: saved }));
    story.resolve(ReadAgain, ReviewMessage.FailedLoad({ version: 2, message: 'No.' }));
    story.send(ReviewMessage.PressedSince());
    story.resolve(ShowLoaded, against(3, { since: 1 })).resolve(UseVersion, used);
    story.send(ReviewMessage.RequestedLoad());
    story.resolve(ReadAgain, against(4, {})).resolve(UseVersion, used);

    expect(story.model).toMatchObject({
      baseNotice: name + ' is in ' + base + ' now, so this compares with ' + base + '.',
    });
  }),
);
