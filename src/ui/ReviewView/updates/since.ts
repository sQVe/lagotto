import { sayAgain } from '../../reload/announce.ts';
import { ReviewDefinition } from '../definition.ts';
import { startLoad } from '../versions/loading.ts';
import { hasSince, isSince } from '../versions/views.ts';

/** Shows only what changed since an earlier load, or all of it again. */
export const sinceUpdates = {
  FoundSince: ReviewDefinition.update('FoundSince', ({ model }, { version, ...found }) => {
    if (model.state !== 'ready' || model.version !== version || model.since) {
      return model;
    }

    const isNew = found.edits > 0 && found.opened !== model.seenSince;

    return { ...model, since: { ...found, isNew } };
  }),
  FailedSince: ReviewDefinition.update('FailedSince', ({ model }, { version, message }) =>
    model.state === 'ready' && model.version === version
      ? {
          ...model,
          since: model.since ?? { opened: 0, when: '', edits: 0, isNew: false },
          sinceProblem: message,
        }
      : model,
  ),
  ClosedSinceProblem: ReviewDefinition.update('ClosedSinceProblem', ({ model }) =>
    model.state === 'ready' ? { ...model, sinceProblem: undefined } : model,
  ),
  NotedCopy: ReviewDefinition.update('NotedCopy', ({ model }) => model),
  // What there is to compare with can still be on its way, so this says nothing about it.
  FailedNoteCopy: ReviewDefinition.update('FailedNoteCopy', ({ model }, { version, message }) =>
    model.state === 'ready' && model.version === version
      ? { ...model, sinceProblem: message }
      : model,
  ),
  PressedSince: ReviewDefinition.update('PressedSince', (context) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    if (!hasSince(model)) {
      return { ...model, reached: sayAgain('No edits since an earlier load', model.reached) };
    }

    const view = isSince(model) ? 'whole' : 'since';
    const next = startLoad(model, view);

    return context.set(next.model).run(...next.run);
  }),
};
