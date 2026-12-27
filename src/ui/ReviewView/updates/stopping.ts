import { ReviewDefinition } from '../definition.ts';
import { SavePlace } from '../host.ts';

/** Remembers where the reader is. */
export const stoppingUpdates = {
  StoppedAt: ReviewDefinition.update('StoppedAt', (context, { place }) => {
    const { model } = context;

    return model.state === 'ready'
      ? context.set(model).run(SavePlace.make({ version: model.version, place }))
      : model;
  }),
  SavedPlace: ReviewDefinition.update('SavedPlace', ({ model }) => model),
};
