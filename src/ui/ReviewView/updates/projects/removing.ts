import { Struct } from 'effect';

import { byName } from '../../../../core/choices/choices.ts';
import { FadeSwitcher, LeaveRemoved, WaitForRemoved } from '../../browser.ts';
import { ReviewDefinition } from '../../definition.ts';
import type { Ready } from '../../definition.ts';
import { ReadReview, RemoveProject, RestoreProject } from '../../host.ts';
import { removeShown } from '../../versions/loading.ts';
import { goTo, openFolder } from '../switching/goTo.ts';

type Repositories = Ready['repositories'];

const without = (repositories: Repositories, folder: string) =>
  repositories.filter((other) => other.folder !== folder);

/** Takes a project off the list of all, and puts it back. */
export const removingUpdates = {
  PickedRemove: ReviewDefinition.update('PickedRemove', (context, { project }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const isShown = model.repositories.some(({ current, folder }) => current && folder === project);

    if (!isShown) {
      return context.set(model).run(RemoveProject.make({ project }));
    }

    const next = removeShown({ ...model, switcher: { ...model.switcher, open: false } }, project);

    return context.set(next.model).run(FadeSwitcher.make({}), ...next.run);
  }),
  RemovedProject: ReviewDefinition.update('RemovedProject', (context, answer) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const { reviews, now } = answer;
    const project = model.repositories.find(({ folder }) => folder === answer.project);

    if (project === undefined) {
      return model;
    }

    if (!project.current) {
      const isOnItsPage = model.settings.scope === project.folder;
      const scope = isOnItsPage ? undefined : model.settings.scope;

      return context
        .set({
          ...model,
          repositories: without(model.repositories, project.folder),
          settings: { ...model.settings, scope },
          removed: { project },
        })
        .run(LeaveRemoved.make({}), WaitForRemoved.make({}));
    }

    const removed = { project, folder: model.review.folder };
    // Never open a branch that the reader did not leave there.
    const next = reviews.find(({ isMoved }) => isMoved !== true);

    if (next === undefined) {
      return context
        .set({ state: 'empty', reviews, now, problem: undefined, removed })
        .run(LeaveRemoved.make({}), WaitForRemoved.make({}));
    }

    const closed = {
      ...model,
      removed,
      load: { ...model.load, start: { reviews, now } },
      settings: { ...model.settings, open: false },
    };

    // The reader did not choose this one, so it does not hold against a thread in T3.
    const { model: going, run } = openFolder(closed, next.folder);

    return context.set(going).run(...run, WaitForRemoved.make({}));
  }),
  FailedRemoval: ReviewDefinition.update('FailedRemoval', (context, { message }) => {
    const { model } = context;

    if (model.state === 'loading') {
      return model;
    }

    if (model.state === 'empty') {
      return { ...model, problem: message };
    }

    // The page and Settings say what is wrong, and the list of branches would cover that.
    return context
      .set({ ...model, problem: message, switcher: { ...model.switcher, open: false } })
      .run(FadeSwitcher.make({}));
  }),
  FailedRestore: ReviewDefinition.update('FailedRestore', (context, { removed, message }) => {
    const { model } = context;

    // Offers it again, unless another project was removed meanwhile.
    return model.state === 'loading'
      ? model
      : context
          .set({ ...model, removed: model.removed ?? removed, problem: message })
          .run(WaitForRemoved.make({}));
  }),
  PickedRestore: ReviewDefinition.update('PickedRestore', (context) => {
    const { model } = context;

    if (model.state === 'loading' || model.removed === undefined) {
      return model;
    }

    const { removed } = model;

    return context
      .set({ ...model, removed: undefined })
      .run(RestoreProject.make({ removed }), LeaveRemoved.make({}));
  }),
  RestoredProject: ReviewDefinition.update('RestoredProject', (context, { removed }) => {
    const { model } = context;
    const { project, folder } = removed;

    if (model.state === 'empty' && folder !== undefined) {
      return context.set({ state: 'loading' }).run(ReadReview.make({ folder }));
    }

    if (model.state !== 'ready') {
      return model;
    }

    if (folder !== undefined) {
      const load = Struct.omit(model.load, ['start']);
      const { model: next, run } = goTo({ ...model, load }, folder);

      return context.set(next).run(...run);
    }

    const others = without(model.repositories, project.folder);

    return { ...model, repositories: [...others, project].toSorted(byName) };
  }),
  ClosedRemoved: ReviewDefinition.update('ClosedRemoved', (context) => {
    const { model } = context;

    return model.state === 'loading'
      ? model
      : context.set({ ...model, removed: undefined }).run(LeaveRemoved.make({}));
  }),
  PassedRemoved: ReviewDefinition.update('PassedRemoved', ({ model }) =>
    model.state === 'loading' ? model : { ...model, removed: undefined },
  ),
};
