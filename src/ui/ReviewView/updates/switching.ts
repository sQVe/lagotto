import { HtmlCommand } from 'effect/ui/html';

import { firstBranch, nameProject } from '../../switcher.ts';
import { FadeSwitcher, FocusDiff } from '../browser.ts';
import { ReviewDefinition, ReviewMessage } from '../definition.ts';
import type { Ready } from '../definition.ts';
import { FindBranches } from '../host.ts';
import { loadFolder } from '../versions/loading.ts';
import { placeOfReader } from '../versions/newer.ts';

const goTo = (model: Ready, folder: string) => {
  const closed = { ...model, switcher: { ...model.switcher, open: false } };
  const { model: next, run } = loadFolder(closed, folder);
  // Leaves a comment before it goes away with its review. That would hold back the next keys.
  const leave = next === closed ? [] : [FocusDiff.make({})];

  return { model: next, run: [FadeSwitcher.make({}), ...leave, ...run] };
};

/** Opens the list of branches and goes to another one. */
export const switchingUpdates = {
  RequestedSwitcher: ReviewDefinition.update('RequestedSwitcher', (context) =>
    context.set(context.model).run(HtmlCommand.waitForPaint(() => ReviewMessage.OpenedSwitcher())),
  ),
  OpenedSwitcher: ReviewDefinition.update('OpenedSwitcher', (context) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    // What was found the last time shows until there is a newer answer.
    const switcher = {
      ...model.switcher,
      open: true,
      drawn: true,
      query: '',
      problem: undefined,
      isEntered: false,
    };

    return context.set({ ...model, switcher }).run(FindBranches.make({}));
  }),
  ClosedSwitcher: ReviewDefinition.update('ClosedSwitcher', (context) => {
    const { model } = context;

    return model.state === 'ready'
      ? context
          .set({ ...model, switcher: { ...model.switcher, open: false } })
          .run(FadeSwitcher.make({}))
      : model;
  }),
  FadedSwitcher: ReviewDefinition.update('FadedSwitcher', ({ model }) =>
    model.state === 'ready' && !model.switcher.open
      ? { ...model, switcher: { ...model.switcher, drawn: false } }
      : model,
  ),
  TypedBranch: ReviewDefinition.update('TypedBranch', ({ model }, { query }) =>
    model.state === 'ready'
      ? { ...model, switcher: { ...model.switcher, query, isEntered: false } }
      : model,
  ),
  EnteredBranch: ReviewDefinition.update('EnteredBranch', ({ model }) =>
    model.state === 'ready'
      ? { ...model, switcher: { ...model.switcher, isEntered: true } }
      : model,
  ),
  FoundBranches: ReviewDefinition.update('FoundBranches', (context, { found }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const { open, isEntered } = model.switcher;
    const next = { ...model, switcher: { ...model.switcher, found, isEntered: false } };
    const project = nameProject(model.repositories);
    const first = firstBranch(next.switcher, { ...placeOfReader(model), project });

    if (!open || !isEntered || first === undefined) {
      return next;
    }

    const opening = goTo(next, first);

    return context.set(opening.model).run(...opening.run);
  }),
  FailedBranches: ReviewDefinition.update('FailedBranches', ({ model }, { message }) =>
    model.state === 'ready'
      ? { ...model, switcher: { ...model.switcher, found: undefined, problem: message } }
      : model,
  ),
  PickedBranch: ReviewDefinition.update('PickedBranch', (context, { folder }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const next = goTo(model, folder);

    return context.set(next.model).run(...next.run);
  }),
};
