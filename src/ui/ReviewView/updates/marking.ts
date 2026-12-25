import { reachable } from '../../fileSelection.ts';
import { turnLines, turnViewed, withFailed, withoutSaved } from '../../viewed.ts';
import { ReviewDefinition } from '../definition.ts';
import { moveTo } from '../moving.ts';
import { goAfter, saveChanges } from '../sending.ts';

/** Marks files and lines as viewed. */
export const markingUpdates = {
  ToggledViewed: ReviewDefinition.update('ToggledViewed', (context, { index }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const { model: turned, marks, below } = turnViewed(model, index, reachable(model));

    const to = below ?? index;
    const { moved, searches } = goAfter(model, turned, { act: 'pick', from: index, to });

    const { saving, save } = saveChanges(moved, marks);

    return context.set(saving).run(...searches, save);
  }),
  TurnedFile: ReviewDefinition.update('TurnedFile', (context, { index }) => {
    const { model } = context;

    // Another file can be the current one since the key was pressed.
    if (model.state !== 'ready' || index !== model.selected || !model.listed.includes(index)) {
      return model;
    }

    const { model: turned, marks, next } = turnViewed(model, index, reachable(model));

    const act = next === undefined ? 'pick' : 'visit';
    const to = next ?? index;
    const { moved, searches } = goAfter(model, turned, { act, from: index, to });

    const { saving, save } = saveChanges(moved, marks);

    return context.set(saving).run(...searches, save);
  }),
  MarkedLines: ReviewDefinition.update('MarkedLines', (context, { picked, viewed, go }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const { model: turned, marks, ...others } = turnLines(model, picked, viewed, reachable(model));
    // Within a file, the diff goes to the next change itself.

    const [act, to] = go ? (['visit', others.next] as const) : (['pick', others.below] as const);

    const from = picked.at(-1)?.index ?? -1;
    const { moved, searches } = goAfter(model, turned, { act, from, to });

    const { saving, save } = saveChanges(moved, marks);

    return context.set(saving).run(...searches, save);
  }),
  PickedLines: ReviewDefinition.update('PickedLines', ({ model }) =>
    model.state === 'ready' ? moveTo(model, 'part', model.selected) : model,
  ),
  // Only the diff knows whether the reader sees the file, so it turns the mark itself.
  PickedViewed: ReviewDefinition.update('PickedViewed', ({ model }) =>
    model.state === 'ready' && model.pointed === undefined
      ? moveTo(model, 'file', model.selected)
      : model,
  ),
  SavedMarks: ReviewDefinition.update('SavedMarks', ({ model }, { marks }) => {
    if (model.state !== 'ready') {
      return model;
    }

    const unsavedMarks = withoutSaved(model.unsavedMarks, marks);
    const isSaved = unsavedMarks.length === 0 && model.unsavedPlaces.length === 0;
    const marksProblem = isSaved ? undefined : model.marksProblem;

    return { ...model, unsavedMarks, marksProblem };
  }),
  FailedMarks: ReviewDefinition.update(
    'FailedMarks',
    ({ model }, { marks, places = [], message }) => {
      if (model.state !== 'ready') {
        return model;
      }

      const unsavedPlaces = [...model.unsavedPlaces, ...places.map(({ index }) => index)];
      const failed = places.filter((placed) => placed.waited === true);
      const unsavedWaited = [...model.unsavedWaited, ...failed.map(({ index }) => index)];

      return {
        ...model,
        unsavedMarks: withFailed(model, marks),
        unsavedPlaces,
        unsavedWaited,
        marksProblem: message,
      };
    },
  ),
  ClosedMarksProblem: ReviewDefinition.update('ClosedMarksProblem', ({ model }) =>
    model.state === 'ready' ? { ...model, marksProblem: undefined } : model,
  ),
};
