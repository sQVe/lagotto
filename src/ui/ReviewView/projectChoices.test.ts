import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { Story } from 'effect/ui/testing';
import { describe, expect } from 'vitest';

import { loaded, marks, review } from '../../../tests/reviewStories.ts';
import { FadeSwitcher, FocusDiff } from './browser.ts';
import { ReviewMessage } from './definition.ts';
import { ReadAgain, ReadReview, SaveChoices, UseVersion } from './host.ts';
import { ReviewViewNoDeps } from './ReviewView.ts';

const projectsAt = (open: string) =>
  ['here', 'there'].map((name) => ({
    folder: '/repos/' + name,
    name,
    path: '~/' + name,
    current: name === open,
  }));

const startTwo = Effect.gen(function* () {
  const story = yield* Story.make(ReviewViewNoDeps, {});

  story.resolve(
    ReadReview,
    ReviewMessage.LoadedReview({ ...loaded, repositories: projectsAt('here') }),
  );

  return story;
});

/** Opens a branch of the other project, or one of the same. */
const openIn = (
  story: Effect.Success<typeof startTwo>,
  {
    folder,
    open,
    hide,
    version = 1,
    elsewhere = {},
  }: {
    folder: string;
    open: string;
    hide: string;
    version?: number;
    elsewhere?: Record<string, string>;
  },
) => {
  story.send(ReviewMessage.PickedBranch({ folder }));
  story.resolve(FadeSwitcher, ReviewMessage.FadedSwitcher());
  story.resolve(FocusDiff, ReviewMessage.FocusedDiff());

  story.resolve(
    ReadAgain,
    ReviewMessage.LoadedAgain({
      version,
      review: { ...review, folder, branch: 'other' },
      marks,
      comments: { shown: [] },
      chosen: {
        choices: { ...loaded.choices, hide, elsewhere, layout: 'split' },
        repositories: projectsAt(open),
      },
    }),
  );

  story.resolve(UseVersion, ReviewMessage.UsedVersion());
  story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
};

const changes = { hide: '*.lock' };
const project = '/repos/here';
const failed = ReviewMessage.FailedSave({ changes, project, message: 'It is full.' });

describe('the hidden files of a project', () => {
  it.effect('stay with it when another one opens, also when they are not saved', () =>
    Effect.gen(function* () {
      const story = yield* startTwo;

      story.send(ReviewMessage.PickedChoices({ changes })).resolve(SaveChoices, failed);
      openIn(story, { folder: '/there/topic', open: 'there', hide: '*.md' });

      expect(story.model).toMatchObject({
        choices: { hide: '*.md', layout: loaded.choices.layout },
        unsaved: { elsewhere: { [project]: '*.lock' } },
        repositories: [{ current: false }, { current: true }],
      });
    }),
  );

  it.effect('stay on another branch of it, also when they are not saved', () =>
    Effect.gen(function* () {
      const story = yield* startTwo;

      story.send(ReviewMessage.PickedChoices({ changes })).resolve(SaveChoices, failed);
      openIn(story, { folder: '/here/topic', open: 'here', hide: '*.old' });

      expect(story.model).toMatchObject({
        choices: { hide: '*.lock' },
        unsaved: { hide: '*.lock' },
      });
    }),
  );

  it.effect('are not mixed up when the save fails after another one opened', () =>
    Effect.gen(function* () {
      const story = yield* startTwo;

      story.send(ReviewMessage.PickedChoices({ changes })).keepPending(SaveChoices);
      openIn(story, { folder: '/there/topic', open: 'there', hide: '*.md' });
      story.resolve(SaveChoices, failed);

      expect(story.model).toMatchObject({
        choices: { hide: '*.md' },
        unsaved: { elsewhere: { [project]: '*.lock' } },
      });
    }),
  );

  it.effect('stay with it when one was added from the menu', () =>
    Effect.gen(function* () {
      const story = yield* startTwo;
      const added = { hideAlso: ['*.lock'] };

      story
        .send(ReviewMessage.PickedChoices({ changes: added }))
        .resolve(
          SaveChoices,
          ReviewMessage.FailedSave({ changes: added, project, message: 'It is full.' }),
        );

      openIn(story, { folder: '/there/topic', open: 'there', hide: '*.md' });
      story.send(ReviewMessage.PickedChoices({ changes: { wrap: false } }));

      const kept = { wrap: false, alsoElsewhere: { [project]: ['*.lock'] } };

      story.expectExact(SaveChoices.make({ changes: kept }));
      story.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: kept }));
      expect(story.model).toMatchObject({ choices: { hide: '*.md' }, unsaved: {} });
    }),
  );

  it.effect('are added after all when the reader comes back before they are saved', () =>
    Effect.gen(function* () {
      const story = yield* startTwo;
      const added = { hideAlso: ['*.lock'] };

      story
        .send(ReviewMessage.PickedChoices({ changes: added }))
        .resolve(
          SaveChoices,
          ReviewMessage.FailedSave({ changes: added, project, message: 'It is full.' }),
        );

      openIn(story, { folder: '/there/topic', open: 'there', hide: '*.md' });
      // Another window hid something here meanwhile.
      openIn(story, { folder: '/here/topic', open: 'here', hide: '*.snap', version: 2 });

      expect(story.model).toMatchObject({
        choices: { hide: '*.snap, *.lock' },
        unsaved: { hideAlso: ['*.lock'] },
      });
    }),
  );

  it.effect('include what another window hid there, once a pattern could not be added', () =>
    Effect.gen(function* () {
      const story = yield* startTwo;
      const added = { hideAlso: ['*.lock'] };
      const elsewhere = { [project]: '*.snap' };

      story
        .send(ReviewMessage.PickedChoices({ changes: added }))
        .resolve(
          SaveChoices,
          ReviewMessage.FailedSave({ changes: added, project, message: 'It is full.' }),
        );

      openIn(story, { folder: '/there/topic', open: 'there', hide: '*.md', elsewhere });

      // Settings shows this list, and saves all of it.
      expect(story.model).toMatchObject({
        choices: { elsewhere: { [project]: '*.snap, *.lock' } },
      });
    }),
  );

  it.effect('stay to be added when a retry fails after the reader came back', () =>
    Effect.gen(function* () {
      const story = yield* startTwo;
      const added = { hideAlso: ['*.lock'] };
      const retry = { wrap: false, alsoElsewhere: { [project]: ['*.lock'] } };

      story
        .send(ReviewMessage.PickedChoices({ changes: added }))
        .resolve(
          SaveChoices,
          ReviewMessage.FailedSave({ changes: added, project, message: 'It is full.' }),
        );

      openIn(story, { folder: '/there/topic', open: 'there', hide: '*.md' });
      story.send(ReviewMessage.PickedChoices({ changes: { wrap: false } }));
      story.keepPending(SaveChoices);
      openIn(story, { folder: '/here/topic', open: 'here', hide: '*.snap', version: 2 });

      expect(story.model).toMatchObject({ choices: { hide: '*.snap, *.lock' } });

      story.resolve(
        SaveChoices,
        ReviewMessage.FailedSave({ changes: retry, message: 'It is full.' }),
      );

      expect(story.model).toMatchObject({ unsaved: { hideAlso: ['*.lock'], wrap: false } });
    }),
  );

  it.effect('stay cleared when an older retry to add one fails', () =>
    Effect.gen(function* () {
      const story = yield* startTwo;
      const added = { hideAlso: ['*.lock'] };
      const retry = { wrap: false, alsoElsewhere: { [project]: ['*.lock'] } };
      const cleared = { elsewhere: { [project]: '' } };

      story
        .send(ReviewMessage.PickedChoices({ changes: added }))
        .resolve(
          SaveChoices,
          ReviewMessage.FailedSave({ changes: added, project, message: 'It is full.' }),
        );

      openIn(story, { folder: '/there/topic', open: 'there', hide: '*.md' });
      story.send(ReviewMessage.PickedChoices({ changes: { wrap: false } }));
      story.keepPending(SaveChoices);
      story.send(ReviewMessage.PickedChoices({ changes: cleared })).keepPending(SaveChoices);

      story
        .resolve(SaveChoices, ReviewMessage.FailedSave({ changes: retry, message: 'It is full.' }))
        .keepPending(SaveChoices);

      story.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: cleared }));
      expect(story.model).toMatchObject({ unsaved: { wrap: false } });
      expect(story.model).not.toHaveProperty('unsaved.alsoElsewhere');
      expect(story.model).not.toHaveProperty('unsaved.elsewhere');
    }),
  );

  it.effect('keep what was typed last when only an earlier save of it succeeds', () =>
    Effect.gen(function* () {
      const story = yield* startTwo;
      const early = { hide: '*.loc' };

      story.send(ReviewMessage.PickedChoices({ changes: early })).keepPending(SaveChoices);
      story.send(ReviewMessage.PickedChoices({ changes })).keepPending(SaveChoices);

      story
        .resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: early, project }))
        .keepPending(SaveChoices);

      openIn(story, {
        folder: '/there/topic',
        open: 'there',
        hide: '*.md',
        elsewhere: { [project]: '*.loc' },
      });

      story.resolve(SaveChoices, failed);

      expect(story.model).toMatchObject({
        choices: { hide: '*.md', elsewhere: { [project]: '*.lock' } },
        unsaved: { elsewhere: { [project]: '*.lock' } },
      });
    }),
  );

  it.effect(
    'come from the host once all saves are done, also when one was added while typing',
    () =>
      Effect.gen(function* () {
        const story = yield* startTwo;
        const added = { hideAlso: ['*.snap'] };

        story.send(ReviewMessage.PickedChoices({ changes })).keepPending(SaveChoices);
        story.send(ReviewMessage.PickedChoices({ changes: added })).keepPending(SaveChoices);

        story
          .resolve(SaveChoices, ReviewMessage.SavedChoices({ changes, project }))
          .keepPending(SaveChoices);

        story.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: added, project }));

        // Another window added one more meanwhile.
        const elsewhere = { [project]: '*.lock, *.snap, *.md' };

        openIn(story, { folder: '/there/topic', open: 'there', hide: '', elsewhere });
        expect(story.model).toMatchObject({ choices: { elsewhere } });
      }),
  );

  it.effect('are not mixed up when adding one fails after another project opened', () =>
    Effect.gen(function* () {
      const story = yield* startTwo;
      const one = { hideAlso: ['*.lock'] };
      const two = { hideAlso: ['*.snap'] };

      story.send(ReviewMessage.PickedChoices({ changes: one })).keepPending(SaveChoices);
      story.send(ReviewMessage.PickedChoices({ changes: two }));

      story.expectExact(
        SaveChoices.make({ changes: one, project }),
        SaveChoices.make({ changes: two, project }),
      );

      openIn(story.keepPending(SaveChoices), {
        folder: '/there/topic',
        open: 'there',
        hide: '*.md',
      });

      const lost = ReviewMessage.FailedSave({ changes: one, project, message: 'It is full.' });
      const unsaved = { alsoElsewhere: { [project]: ['*.lock'] } };

      story.resolve(SaveChoices, lost);
      expect(story.model).toMatchObject({ choices: { hide: '*.md' }, unsaved });
      // The other one is still to be saved.
      story.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: two, project }));
      expect(story.model).toMatchObject({ unsaved });
    }),
  );
});
