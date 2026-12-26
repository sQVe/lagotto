import { HtmlCommand } from 'effect/ui/html';

import { firstBranch, nameProject, nextToCount } from '../../switcher.ts';
import { FadeSwitcher, FocusDiff } from '../browser.ts';
import { ReviewDefinition, ReviewMessage } from '../definition.ts';
import type { Ready } from '../definition.ts';
import { CountLeft, FindBranches } from '../host.ts';
import { loadFolder } from '../versions/loading.ts';
import { placeOfReader } from '../versions/newer.ts';

const goTo = (model: Ready, folder: string) => {
  const closed = { ...model, switcher: { ...model.switcher, open: false } };
  const { model: next, run } = loadFolder(closed, folder);
  // Leaves a comment before it goes away with its review. That would hold back the next keys.
  const leave = next === closed ? [] : [FocusDiff.make({})];

  return { model: next, run: [FadeSwitcher.make({}), ...leave, ...run] };
};

const placeOf = (model: Ready) => ({
  ...placeOfReader(model),
  project: nameProject(model.repositories),
});

/** Counts one branch at a time, so that the computer stays free for the reader. */
const countNext = (model: Ready) => {
  const folder = nextToCount(model.switcher, placeOf(model));

  return folder === undefined
    ? { model, run: [] }
    : {
        model: { ...model, switcher: { ...model.switcher, counting: 'now' as const } },
        run: [CountLeft.make({ folder })],
      };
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

    const isCounting = model.switcher.counting !== 'no';

    // What was found the last time shows until there is a newer answer.
    const switcher = {
      ...model.switcher,
      open: true,
      drawn: true,
      query: '',
      problem: undefined,
      counted: [],
      counting: isCounting ? ('before' as const) : ('no' as const),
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
  TypedBranch: ReviewDefinition.update('TypedBranch', (context, { query }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const switcher = { ...model.switcher, query, isEntered: false };
    const next = countNext({ ...model, switcher });

    return context.set(next.model).run(...next.run);
  }),
  CountedLeft: ReviewDefinition.update('CountedLeft', (context, { folder, left }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const { switcher } = model;
    const others = switcher.left.filter((other) => other.folder !== folder);
    const found = left === undefined ? [] : [{ folder, left }];
    // The reader can have viewed files since a count that began before.
    const isNew = switcher.counting === 'now';
    const counted = isNew ? [...switcher.counted, folder] : switcher.counted;

    const next = countNext({
      ...model,
      switcher: {
        ...switcher,
        left: [...others, ...found],
        counted,
        counting: 'no',
      },
    });

    return context.set(next.model).run(...next.run);
  }),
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
    const first = firstBranch(next.switcher, placeOf(model));

    if (!open || !isEntered || first === undefined) {
      const counting = countNext(next);

      return context.set(counting.model).run(...counting.run);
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
