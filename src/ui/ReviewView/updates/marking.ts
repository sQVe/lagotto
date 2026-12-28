import { reachable } from '../../fileSelection.ts';
import { finishedIn } from '../../narrowing.ts';
import { turnLines, turnViewed, withFailed, withoutSaved } from '../../viewed.ts';
import { WaitForNotice } from '../browser.ts';
import { ReviewDefinition } from '../definition.ts';
import type { Ready } from '../definition.ts';
import { moveTo } from '../moving.ts';
import { goAfter, saveChanges, tell } from '../sending.ts';
import { afterSave, refuseLoad } from '../versions/loading.ts';

/** Where the diff goes on, which stays with its own file while the reader marks another beside it. */
const onward = (model: Ready, from: number, aside: boolean, to: number | undefined) =>
  aside && from !== model.selected ? undefined : to;

/**
 * The files with new marks whose place in the queue has to be saved too. A load puts each file that
 * changed since it was viewed first, until it has a mark. Then the others would come before it.
 */
const begunIn = ({ queue, changed }: Ready, picked: readonly { readonly index: number }[]) => {
  const marked = new Set(picked.map(({ index }) => index));
  const waiting = queue.map(({ index }) => index).filter((index) => changed.includes(index));

  return waiting.slice(0, -1).filter((index) => marked.has(index));
};

/** Marks files and lines as viewed. */
export const markingUpdates = {
  ToggledViewed: ReviewDefinition.update('ToggledViewed', (context, { index, aside = false }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const { model: turned, marks, below } = turnViewed(model, index, reachable(model));

    const to = onward(model, index, aside, below ?? index);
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
  MarkedLines: ReviewDefinition.update(
    'MarkedLines',
    (context, { picked, viewed, go, aside = false }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const {
        model: turned,
        marks,
        ...others
      } = turnLines(model, picked, viewed, reachable(model));
      // Within a file, the diff goes to the next change itself.

      const [act, next] = go
        ? (['visit', others.next] as const)
        : (['pick', others.below] as const);

      const from = picked.at(-1)?.index ?? -1;
      const begun = begunIn(turned, picked);
      const before = new Set(model.viewed);
      const done = turned.viewed.filter((index) => !before.has(index));

      // The diff says when the reader has seen the last change turn quiet.
      if (go && done.length > 0) {
        const held = finishedIn(model).filter((index) => turned.viewed.includes(index));
        const finishing = { files: Array.from(new Set([...held, ...done])), next };
        const { saving, save } = saveChanges({ ...turned, finishing }, marks, begun);

        return context.set(saving).run(save);
      }

      const to = onward(model, from, aside, next);
      const { moved, searches } = goAfter(model, turned, { act, from, to });

      const { saving, save } = saveChanges(moved, marks, begun);

      return context.set(saving).run(...searches, save);
    },
  ),
  PickedLines: ReviewDefinition.update('PickedLines', ({ model }) => {
    if (model.state !== 'ready') {
      return model;
    }

    const next = moveTo(model, 'part', model.selected);

    // Space from the menu stays at the place that a list led to, as the key does.
    return model.placed === model.sequence ? { ...next, placed: next.sequence } : next;
  }),
  FoundNoChange: ReviewDefinition.update('FoundNoChange', (context) =>
    context.model.state === 'ready'
      ? context.set(tell(context.model, 'No change to mark here.')).run(WaitForNotice.make({}))
      : context.model,
  ),
  // Only the diff knows whether the reader sees the file, so it turns the mark itself.
  PickedViewed: ReviewDefinition.update('PickedViewed', ({ model }) =>
    model.state === 'ready' && model.pointed === undefined
      ? moveTo(model, 'file', model.selected)
      : model,
  ),
  SavedMarks: ReviewDefinition.update('SavedMarks', (context, { marks }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const unsavedMarks = withoutSaved(model.unsavedMarks, marks);
    const isSaved = unsavedMarks.length === 0 && model.unsavedPlaces.length === 0;
    const marksProblem = isSaved ? undefined : model.marksProblem;

    const saves = Math.max(0, model.saves - 1);
    const saved = { ...model, unsavedMarks, marksProblem, saves };

    const next = afterSave(saved);

    return context.set(next.model).run(...next.run);
  }),
  FailedMarks: ReviewDefinition.update(
    'FailedMarks',
    (context, { marks, places = [], message }) => {
      const { model } = context;

      if (model.state !== 'ready') {
        return model;
      }

      const saves = Math.max(0, model.saves - 1);

      const unsavedPlaces = [
        ...model.unsavedPlaces,
        ...places.filter((placed) => !placed.following).map(({ index }) => index),
      ];

      const waited = places.filter((placed) => placed.waited === true || placed.place === 'files');

      const failed = {
        ...model,
        unsavedMarks: withFailed(model, marks),
        unsavedPlaces,
        unsavedWaited: [...model.unsavedWaited, ...waited.map(({ index }) => index)],
        marksProblem: message,
        saves,
      };

      const refused = refuseLoad(failed);

      return context.set(refused.model).run(...refused.run);
    },
  ),
  ClosedMarksProblem: ReviewDefinition.update('ClosedMarksProblem', ({ model }) =>
    model.state === 'ready' ? { ...model, marksProblem: undefined } : model,
  ),
};
