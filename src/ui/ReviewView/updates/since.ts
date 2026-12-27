import { sayAgain } from '../../reload/announce.ts';
import { ReviewDefinition } from '../definition.ts';
import type { Ready } from '../definition.ts';
import { nameKind } from '../opening.ts';
import { startLoad } from '../versions/loading.ts';
import { hasSince, isSince } from '../versions/views.ts';

const nothingEarlier = {
  opened: 0,
  when: '',
  isCopied: false,
  edits: 0,
  files: [],
  isNew: false,
};

const sayNothingNew = (model: Ready): Ready => ({
  ...model,
  reached: sayAgain('No edits since an earlier load', model.reached),
});

/** Shows only what changed since an earlier load, or all of it again. */
export const sinceUpdates = {
  FoundSince: ReviewDefinition.update('FoundSince', ({ model }, { version, ...found }) => {
    if (model.state !== 'ready' || model.version !== version || model.since) {
      return model;
    }

    const isNew = found.edits > 0 && found.opened !== model.seenSince;

    return { ...model, since: { ...found, files: found.files.map(nameKind), isNew } };
  }),
  FailedSince: ReviewDefinition.update('FailedSince', ({ model }, { version, message }) =>
    model.state === 'ready' && model.version === version
      ? {
          ...model,
          since: model.since ?? nothingEarlier,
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
      return sayNothingNew(model);
    }

    const view = isSince(model) ? 'whole' : 'since';
    const next = startLoad(model, view);

    return context.set(next.model).run(...next.run);
  }),
  PickedView: ReviewDefinition.update('PickedView', (context, { view }) => {
    const { model } = context;

    if (model.state !== 'ready' || isSince(model) === (view === 'since')) {
      return model;
    }

    // The edits can be gone by the time that a click arrives.
    if (view === 'since' && !hasSince(model)) {
      return sayNothingNew(model);
    }

    const next = startLoad(model, view);

    return context.set(next.model).run(...next.run);
  }),
};
