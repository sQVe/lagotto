import { reachable } from '../../fileSelection.ts';
import { clearable, finishedIn, leaveFinished } from '../../narrowing.ts';
import { clearFiles, putOff, returnable, turnReview, undoClear } from '../../queue.ts';
import { sayAgain } from '../../reload/announce.ts';
import { isWaiting } from '../../viewed.ts';
import { ReviewDefinition } from '../definition.ts';
import type { Ready } from '../definition.ts';
import { describeCleared } from '../drawing.ts';
import { goToListed } from '../moving.ts';
import { goAfter, moveTogether, putOffTogether, rearrange, saveChanges } from '../sending.ts';

type Moving = Pick<Ready, 'selection' | 'pointed' | 'waiting' | 'finishing'>;

/** Whether a file is done, although the list still shows it in the queue. */
const isLeavingReview = (model: Pick<Ready, 'waiting' | 'finishing'>, index: number) =>
  model.waiting.includes(index) && finishedIn(model).includes(index);

/** The files that a hotkey is about, when that is more than the current one. */
const manyIn = (model: Moving) => {
  const { selection, pointed } = model;
  const many = selection.length > 1 ? selection : pointed;

  // Those leave the queue by themselves, and taking them out here would take their marks back.
  return many?.filter((index) => !isLeavingReview(model, index));
};

/** The same files, for the names of the commands that move them. */
export const movedTogether = (model: Moving): readonly number[] => manyIn(model) ?? [];

/** Moves files between the queue, Files and Done. */
export const sortingUpdates = {
  ToggledReview: ReviewDefinition.update('ToggledReview', (context, { index: picked }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const many = picked === undefined ? manyIn(model) : undefined;

    if (many) {
      const isEvery = many.every((index) => isWaiting(model, index));
      const to = isEvery ? 'files' : 'review';
      // Those in the queue keep their place while others join them.
      const files = isEvery ? many : many.filter((index) => !isWaiting(model, index));
      const { next, sends } = moveTogether(leaveFinished(model), { files, to });

      return sends.length > 0 ? context.set(next).run(...sends) : model;
    }

    const index = picked ?? model.selected;

    if (isLeavingReview(model, index)) {
      return model;
    }

    if (!model.listed.includes(index) && picked === undefined) {
      return model;
    }

    const { model: turned, marks, next } = turnReview(model, index, reachable(model));
    const to = index === model.selected ? next : undefined;
    const { moved, searches } = goAfter(model, turned, { act: 'visit', from: index, to });
    const { saving, save } = saveChanges(moved, marks, [index]);

    return context.set(saving).run(...searches, save);
  }),
  PutOff: ReviewDefinition.update('PutOff', (context, { index: picked }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const many = picked === undefined ? manyIn(model) : undefined;

    if (many) {
      const { next, sends } = putOffTogether(leaveFinished(model), many);

      return sends.length > 0 ? context.set(next).run(...sends) : model;
    }

    const index = picked ?? model.selected;

    if (isLeavingReview(model, index)) {
      return model;
    }

    const turned = putOff(model, model.waiting, index, reachable(model));

    if (!turned) {
      return model;
    }

    const to = index === model.selected ? turned.next : undefined;

    const { moved, searches } = goAfter(model, turned.model, {
      act: 'visit',
      from: index,
      to,
    });

    const { saving, save } = saveChanges(moved, turned.marks, [index]);

    return context.set(saving).run(...searches, save);
  }),
  PickedClear: ReviewDefinition.update('PickedClear', (context) => {
    const { model } = context;
    const indices = model.state === 'ready' ? clearable(model) : [];

    if (model.state !== 'ready' || indices.length === 0) {
      return model;
    }

    const { model: turned, marks } = clearFiles(model, indices);
    const { left, searches } = rearrange(model, turned);
    const { saving, save } = saveChanges(goToListed(model, left), marks, indices);

    const reached = sayAgain(describeCleared(indices), model.reached);

    return context
      .set({ ...saving, undoable: indices, queueBefore: model.queue, reached })
      .run(...searches, save);
  }),
  PickedUndo: ReviewDefinition.update('PickedUndo', (context) => {
    const { model } = context;

    if (model.state !== 'ready' || model.undoable.length === 0) {
      return model;
    }

    const { model: turned, marks } = undoClear(
      { ...model, queue: model.queueBefore },
      model.undoable,
    );

    const { left, searches } = rearrange(model, turned);

    const { saving, save } = saveChanges(goToListed(model, left), marks, model.undoable, {
      otherwise: 'uncleared',
    });

    return context.set(saving).run(...searches, save);
  }),
  SortedFile: ReviewDefinition.update('SortedFile', (context, { index, by }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const left = leaveFinished(model);
    const inside = left.sections.find(({ name }) => name === 'Queue')?.files ?? [];

    if (!inside.includes(index)) {
      return model;
    }

    const group = model.selection.includes(index) ? model.selection : [index];
    const picked = new Set(group);
    const visible = inside.filter((file) => picked.has(file));
    const edge = by < 0 ? visible[0] : visible.at(-1);
    const neighbour = inside.indexOf(edge ?? index) + by;

    if (inside[neighbour] === undefined) {
      return model;
    }

    const before = inside[by < 0 ? neighbour : neighbour + 1];

    const files = left.queue.map((file) => file.index).filter((file) => picked.has(file));

    const { next, sends } = moveTogether(left, {
      files,
      to: 'review',
      before,
      keepSelection: true,
    });

    return context.set(next).run(...sends);
  }),
  MovedFiles: ReviewDefinition.update('MovedFiles', (context, { files, to, before }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const { next, sends } = moveTogether(model, { files, to, before });

    return context.set(next).run(...sends);
  }),
  PutBackCleared: ReviewDefinition.update('PutBackCleared', (context) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const { next, sends } = moveTogether(model, { files: returnable(model), to: 'files' });

    return context.set(next).run(...sends);
  }),
  FocusedFolder: ReviewDefinition.update('FocusedFolder', ({ model }, { files }) =>
    model.state === 'ready' ? { ...model, pointed: files } : model,
  ),
};
