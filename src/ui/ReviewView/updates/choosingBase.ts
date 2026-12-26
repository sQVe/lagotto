import { ReviewDefinition } from '../definition.ts';
import { FindBases } from '../host.ts';
import { loadBase, nextFolder } from '../versions/loading.ts';

/** Lists the branches to compare with, and loads the review against another one. */
export const choosingBaseUpdates = {
  RequestedBases: ReviewDefinition.update('RequestedBases', ({ model }) =>
    model.state === 'ready' ? { ...model, askedBases: model.askedBases + 1 } : model,
  ),
  OpenedBases: ReviewDefinition.update('OpenedBases', (context) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const opened = { ...model, openedBases: true };

    // The list will be of the review that is loading, which has its own branches to compare with.
    return nextFolder(model) === undefined
      ? context.set(opened).run(FindBases.make({}))
      : { ...opened, bases: undefined, basesProblem: undefined };
  }),
  FoundBases: ReviewDefinition.update('FoundBases', ({ model }, { bases }) =>
    model.state === 'ready' && nextFolder(model) === undefined
      ? { ...model, bases, basesProblem: undefined }
      : model,
  ),
  FailedBases: ReviewDefinition.update('FailedBases', ({ model }, { message }) =>
    model.state === 'ready' ? { ...model, bases: undefined, basesProblem: message } : model,
  ),
  PickedBase: ReviewDefinition.update('PickedBase', (context, { name }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const { base, defaultBase } = model.review;
    const now = defaultBase === undefined ? null : base;
    const isElsewhere = model.newer?.branch !== undefined;
    const isLoading = model.load.base !== undefined;

    // Picking what is on screen also takes back a pick that is still loading.
    if (name === now && !isLoading && !isElsewhere) {
      return model;
    }

    const next = loadBase(model, name);

    return context.set(next.model).run(...next.run);
  }),
  ClosedBaseNotice: ReviewDefinition.update('ClosedBaseNotice', ({ model }) =>
    model.state === 'ready' ? { ...model, baseNotice: undefined } : model,
  ),
};
