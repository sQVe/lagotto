import { ReviewDefinition } from '../definition.ts';
import { SavePlace } from '../host.ts';

/** Remembers where the reader is. */
export const stoppingUpdates = {
  StoppedAt: ReviewDefinition.update('StoppedAt', (context, { place }) => {
    const { model } = context;

    const file = place.files[place.index];
    const line = place.lines[0];

    const reading =
      place.isInside && file && line
        ? { path: file.path, spot: { line: line.number, side: line.side } }
        : undefined;

    return model.state === 'ready'
      ? context.set({ ...model, reading }).run(SavePlace.make({ version: model.version, place }))
      : model;
  }),
  SavedPlace: ReviewDefinition.update('SavedPlace', ({ model }) => model),
};
