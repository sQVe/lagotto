import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { loaded } from '../../../../../tests/reviewStories.ts';
import { isReady, isUnread, projectsOf } from '../../../switcher.ts';
import { FadeSwitcher, GoToEnd, WaitForProject } from '../../browser.ts';
import { ReviewMessage } from '../../definition.ts';
import { CountLeft, FindBranches, FindProject, ReadReview } from '../../host.ts';
import { ReviewViewNoDeps } from '../../ReviewView.ts';

const unseen = {
  folder: '/work/new',
  name: 'other',
  isDetached: false,
  commit: 'a',
  isAhead: true,
  isEdited: false,
  remote: 'none' as const,
  changed: 0,
  made: 0,
  comments: 0,
};

const branchIn = (folder: string) => ({
  ...unseen,
  folder,
  seen: { at: 0, isOutdated: false },
});

const here = '/repos/here';
const there = '/repos/there';

const foundHere = (before?: string) =>
  ReviewMessage.FoundBranches({
    repository: here,
    found: { now: 0, branches: [branchIn('/work/other')], ...(before !== undefined && { before }) },
  });

const failed = (repository: string) =>
  ReviewMessage.FailedBranches({ repository, message: 'It is gone.' });

/** A review of one of two projects, whose branches are being read before anybody asks. */
const startSettled = Effect.gen(function* () {
  const story = yield* Story.make(ReviewViewNoDeps, {});

  story.resolve(ReadReview, loaded);

  story.given((model) =>
    model.state === 'ready'
      ? {
          ...model,
          repositories: [
            { folder: here, name: 'here', path: '~/here', current: true },
            { folder: there, name: 'there', path: '~/there', current: false },
          ],
        }
      : model,
  );

  story.subscription('settles:true', ReviewMessage.SettledIn()).keepPending(FindBranches);

  const switcher = () => {
    const { model } = story;

    if (model.state !== 'ready') {
      throw new Error('The review is not open.');
    }

    return { ...model.switcher, projects: projectsOf(model.repositories), work: [] };
  };

  return { story, switcher };
});

it.effect('has the branches when the list opens for the first time', () =>
  Effect.gen(function* () {
    const { story, switcher } = yield* startSettled;

    story.resolve(FindBranches, foundHere()).keepPending(FindBranches);
    story.resolve(FindBranches, failed(there));
    expect(switcher()).toMatchObject({ open: false, drawn: false, counted: [] });

    story.send(ReviewMessage.OpenedSwitcher()).keepPending(FindBranches);
    expect(isReady(switcher())).toBe(true);

    // It asks again, because a branch can have changed since.
    story.resolve(FindBranches, foundHere()).keepPending(FindBranches);
    story.resolve(CountLeft, ReviewMessage.CountedLeft({ folder: '/work/other', left: 1 }));
    story.resolve(FindBranches, failed(there));
  }),
);

it.effect('asks nothing twice when the list opens while the branches are read', () =>
  Effect.gen(function* () {
    const { story, switcher } = yield* startSettled;

    story.send(ReviewMessage.OpenedSwitcher()).keepPending(FindBranches);
    expect(switcher().finding).toEqual([here, there]);

    story.send(ReviewMessage.SettledIn()).keepPending(FindBranches);
    expect(switcher().finding).toEqual([here, there]);

    story.resolve(FindBranches, foundHere()).keepPending(FindBranches);
    story.resolve(CountLeft, ReviewMessage.CountedLeft({ folder: '/work/other', left: 1 }));
    story.resolve(FindBranches, failed(there));
  }),
);

it.effect('waits only a while for a slow project that was asked before the list opened', () =>
  Effect.gen(function* () {
    const { story, switcher } = yield* startSettled;

    story.resolve(FindBranches, foundHere(there)).keepPending(FindBranches);
    story.resolve(WaitForProject, ReviewMessage.WaitedForProject({ opening: 0 }));
    expect(switcher().gaveUp).toBe(false);

    story.send(ReviewMessage.OpenedSwitcher()).keepPending(FindBranches);
    expect(isReady(switcher())).toBe(false);

    story.resolve(WaitForProject, ReviewMessage.WaitedForProject({ opening: 1 }));
    expect(isReady(switcher())).toBe(true);

    story.resolve(FindBranches, failed(there)).keepPending(FindBranches).keepPending(CountLeft);
    story.resolve(FindBranches, foundHere()).keepPending(CountLeft);
    story.resolve(CountLeft, ReviewMessage.CountedLeft({ folder: '/work/other', left: 1 }));
  }),
);

it.effect('keeps a list that shows when T3 answers while a project is still read', () =>
  Effect.gen(function* () {
    const { story, switcher } = yield* startSettled;
    const work = [{ title: 'Other', state: 'idle', folder: '/work/other' }] as const;

    story.resolve(FindBranches, foundHere()).keepPending(FindBranches);
    story.send(ReviewMessage.OpenedSwitcher()).keepPending(FindBranches);
    expect(isReady({ ...switcher(), work })).toBe(false);

    story.send(ReviewMessage.FoundT3({ state: 'on', work }));
    story.keepPending(FindBranches);
    expect(isReady({ ...switcher(), work })).toBe(true);

    story.resolve(FindBranches, failed(there)).keepPending(FindBranches).keepPending(CountLeft);
    story.resolve(FindBranches, foundHere()).keepPending(CountLeft);
    story.resolve(CountLeft, ReviewMessage.CountedLeft({ folder: '/work/other', left: 1 }));
  }),
);

it.effect('does not ask again by itself after a failure', () =>
  Effect.gen(function* () {
    const { story, switcher } = yield* startSettled;

    expect(isUnread(switcher())).toBe(false);
    story.resolve(FindBranches, failed(here)).keepPending(FindBranches);
    story.resolve(FindBranches, failed(there));
    expect(isUnread(switcher())).toBe(false);

    expect(story.subscriptions).not.toContain('settles:true');
    story.send(ReviewMessage.SettledIn());
    expect(switcher().finding).toEqual([]);
  }),
);

it.effect('lists the branches of a project where the reader never was after an early Enter', () =>
  Effect.gen(function* () {
    const { story, switcher } = yield* startSettled;
    const found = { now: 0, branches: [unseen] };

    story.send(ReviewMessage.OpenedSwitcher()).keepPending(FindBranches);
    story.send(ReviewMessage.TypedBranch({ query: 'ther' })).keepPending(FindBranches);
    story.send(ReviewMessage.EnteredBranch()).keepPending(FindBranches);
    story.resolve(FindBranches, foundHere()).keepPending(FindBranches).keepPending(WaitForProject);

    story
      .resolve(FindBranches, ReviewMessage.FoundBranches({ repository: there, found }))
      .keepPending(WaitForProject)
      .keepPending(CountLeft);

    story
      .resolve(GoToEnd, ReviewMessage.WentToEnd())
      .keepPending(WaitForProject)
      .keepPending(CountLeft);

    expect(story.model).toMatchObject({ load: { step: 'none' } });
    expect(switcher()).toMatchObject({ open: true, query: 'there ', isEntered: false });

    story
      .resolve(WaitForProject, ReviewMessage.WaitedForProject({ opening: 1 }))
      .keepPending(CountLeft);

    story.resolve(CountLeft, ReviewMessage.CountedLeft({ folder: '/work/new', left: 1 }));
  }),
);

it.effect('closes the list and adds a project that only T3 has', () =>
  Effect.gen(function* () {
    const { story } = yield* startSettled;

    story.resolve(FindBranches, failed(here)).keepPending(FindBranches);
    story.resolve(FindBranches, failed(there));
    story.send(ReviewMessage.PickedNewProject({ folder: '/code/shed' }));

    story
      .expectExact(FadeSwitcher.make({}), FindProject.make({ inT3: '/code/shed' }))
      .keepPending(FindProject)
      .keepPending(FadeSwitcher);

    story.resolve(FadeSwitcher, ReviewMessage.FadedSwitcher()).keepPending(FindProject);
    story.resolve(FindProject, ReviewMessage.FailedProject({ message: 'It is gone.' }));
    expect(story.model).toMatchObject({ switcher: { open: false }, loadProblem: 'It is gone.' });
  }),
);
