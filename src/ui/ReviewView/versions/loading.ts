import { Struct } from 'effect';

import { withUnsaved } from '../../viewed.ts';
import type { Ready } from '../definition.ts';
import type { SaveComments, SaveMarks } from '../host.ts';
import { ReadAgain, ShowLoaded } from '../host.ts';
import { saveChanges, saveComments } from '../sending.ts';

type Saves = ReturnType<typeof SaveMarks.make | typeof SaveComments.make>;

type View = Ready['load']['view'];

const unsaved = ', because some of your marks or comments are not saved. ';

const refusals: Record<View, string> = {
  newest: 'The changes are not loaded' + unsaved + 'Load again to go on without them.',
  since: 'The new edits are not shown' + unsaved + 'Try again to go on without them.',
  whole: 'The whole branch is not shown' + unsaved + 'Try again to go on without them.',
};

/** Saves marks, moves and comments that could not be saved before. */
const saveAgain = (model: Ready): { model: Ready; run: Saves[] } => {
  const { model: commented, saving: run } = saveComments(model);

  if (model.unsavedMarks.length === 0 && model.unsavedPlaces.length === 0) {
    return { model: commented, run };
  }

  const { model: known, marks } = withUnsaved(commented, []);
  const { saving, save } = saveChanges(known, marks);

  return { model: saving, run: [...run, save] };
};

/** What to do next for a load: wait for what is being saved, save what failed before, or read. */
const continueLoad = (
  model: Ready,
  skipsUnsaved = false,
): {
  model: Ready;
  run: (Saves | ReturnType<typeof ReadAgain.make | typeof ShowLoaded.make>)[];
} => {
  const { load } = model;
  const isSaving = model.saves > 0 || model.savingComments;
  const failed = [model.unsavedMarks, model.unsavedPlaces, model.unsavedComments];
  const isUnsaved = failed.some(({ length }) => length > 0);

  if (isSaving) {
    return { model: { ...model, load: { ...load, step: 'waiting' } }, run: [] };
  }

  if (isUnsaved && !skipsUnsaved) {
    return saveAgain({ ...model, load: { ...load, step: 'waiting' } });
  }

  const version = load.version + 1;
  const { view, base } = load;

  const read =
    view === 'newest'
      ? ReadAgain.make({ version, ...(base ? { base } : {}) })
      : ShowLoaded.make({ version, id: model.review.id, view });

  return {
    model: { ...model, load: { ...load, step: 'reading', version } },
    run: [read],
  };
};

/** Goes on with a load that waited for a save. */
export const afterSave = (model: Ready): ReturnType<typeof continueLoad> =>
  model.load.step === 'waiting' ? continueLoad(model) : { model, run: [] };

/**
 * Reads again what is being read, for a comment that the reader starts now. The first answer could
 * come before the box is there, and would take it away.
 */
export const startOver = (model: Ready): ReturnType<typeof continueLoad> =>
  model.load.step === 'reading' ? continueLoad(model, true) : { model, run: [] };

/** Ends a load that waited for something that could not be saved. */
export const refuseLoad = (model: Ready): Ready =>
  model.load.step === 'waiting'
    ? {
        ...model,
        load: { ...model.load, step: 'none' },
        reached: '',
        loadProblem: refusals[model.load.view],
      }
    : model;

const beginLoad = (model: Ready, view: View) => {
  // A mark can fail each time, such as on a full disk, and must not stop every load.
  const skipsUnsaved = model.loadProblem === refusals[view];
  const reached = view === 'newest' ? 'Loading changes…' : model.reached;
  const load = { ...model.load, view };
  const started = { ...model, load, loadProblem: undefined, reached };

  return continueLoad(started, skipsUnsaved);
};

/** Reads newer changes, or another view of those that are loaded. */
export const startLoad = (model: Ready, view: View = 'newest'): ReturnType<typeof continueLoad> => {
  if (model.load.step !== 'none') {
    return { model, run: [] };
  }

  // Another view is of what is loaded, so it says nothing about a branch that was picked.
  const load = view === 'newest' ? model.load : Struct.omit(model.load, ['base']);

  return beginLoad({ ...model, load }, view);
};

/** Loads the review against another branch. A load that is under way starts over. */
export const loadBase = (model: Ready, name: string | null): ReturnType<typeof continueLoad> => {
  // The list is of what is checked out now, and the button says so.
  const branch = model.newer?.branch ?? model.review.branch;

  const load = { ...Struct.omit(model.load, ['left']), base: { branch, name } };

  return beginLoad({ ...model, load }, 'newest');
};
