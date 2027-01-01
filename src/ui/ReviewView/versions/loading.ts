import { Struct } from 'effect';

import type { ListedBranch } from '../../../core/review.ts';
import { findListed, nameReview } from '../../switcher.ts';
import { withUnsaved } from '../../viewed.ts';
import type { Ready } from '../definition.ts';
import type { SaveComments, SaveMarks } from '../host.ts';
import { FindBases, ReadAgain, RemoveProject, ShowLoaded } from '../host.ts';
import { saveChanges, saveComments } from '../sending.ts';
import { pushedToTake } from './pushed.ts';
import { isSince } from './views.ts';

type Saves = ReturnType<typeof SaveMarks.make | typeof SaveComments.make>;

type View = Ready['load']['view'];

const unsaved = ', because some of your marks or comments are not saved. ';

const refusals: Record<View, string> = {
  newest: 'The changes are not loaded' + unsaved + 'Load again to go on without them.',
  since: 'The new edits are not shown' + unsaved + 'Try again to go on without them.',
  whole: 'The whole branch is not shown' + unsaved + 'Try again to go on without them.',
};

const refusalOf = ({ view, removes }: Pick<Ready['load'], 'view' | 'removes'>) =>
  removes === undefined
    ? refusals[view]
    : 'The project is not removed' + unsaved + 'Remove it again to go on without them.';

/** Saves marks, moves and comments that could not be saved before. */
const saveAgain = (model: Ready): { model: Ready; run: Saves[] } => {
  const { model: commented, saving: run } = saveComments(model);

  if (model.unsavedMarks.length === 0 && model.unsavedPlaces.length === 0) {
    return { model: commented, run };
  }

  const { model: known, marks } = withUnsaved(commented, []);
  const { saving, save } = saveChanges(model, known, marks);

  return { model: saving, run: [...run, save] };
};

/** The worktree that takes the place of the one on screen once it is loaded. */
export const nextFolder = ({ load }: Pick<Ready, 'load'>): string | undefined =>
  load.step === 'none' ? undefined : load.folder;

/** Another worktree or base is another comparison, which starts with all of it. */
const stayAmongEdits = (model: Ready): { editsOf?: Pick<Ready['review'], 'branch' | 'base'> } => {
  const { folder, base } = model.load;
  const isSameReview = folder === undefined && base === undefined;

  return isSameReview && isSince(model)
    ? { editsOf: Struct.pick(model.review, ['branch', 'base']) }
    : {};
};

const markedIn = (history: Pick<Ready, 'past' | 'future'>) => {
  const indices = [...history.past, ...history.future].flatMap((step) =>
    step.files.filter((file) => file.total > 0).map((file) => file.index),
  );

  return Array.from(new Set(indices));
};

const previousMarks = (model: Ready) => {
  const { load, whole, review } = model;
  const files = load.view === 'newest' ? markedIn(whole ?? model) : [];
  const edits = whole ? markedIn(model) : [];

  if (load.folder !== undefined || files.length + edits.length === 0) {
    return {};
  }

  return {
    previous: {
      ...Struct.pick(review, ['id', 'session']),
      files,
      ...(edits.length > 0 ? { edits } : {}),
    },
  };
};

/** What to do next for a load: wait for what is being saved, save what failed before, or read. */
const continueLoad = (
  model: Ready,
  skipsUnsaved = false,
): {
  model: Ready;
  run: (
    | Saves
    | ReturnType<typeof ReadAgain.make | typeof ShowLoaded.make | typeof RemoveProject.make>
  )[];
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

  if (load.removes !== undefined) {
    const next = { ...Struct.omit(load, ['removes']), step: 'none' as const };

    return {
      model: { ...model, load: next },
      run: [RemoveProject.make({ project: load.removes })],
    };
  }

  const version = load.version + 1;
  const { view, base } = load;
  const leaves = load.folder === undefined ? {} : { leaves: true as const };
  const folder = load.folder ?? model.review.folder;

  const read =
    view === 'newest'
      ? ReadAgain.make({
          version,
          folder,
          ...(base ? { base } : {}),
          ...pushedToTake(model),
          ...leaves,
          ...previousMarks(model),
          ...stayAmongEdits(model),
        })
      : ShowLoaded.make({ version, id: model.review.id, view, ...previousMarks(model) });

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

/** Lists the branches again without a list, also when one is on its way, which can be an old one. */
export const listAgain = ({
  openedBases,
  bases,
}: Pick<Ready, 'openedBases' | 'bases'>): ReturnType<typeof FindBases.make>[] =>
  openedBases && bases === undefined ? [FindBases.make({})] : [];

/** Ends a load that waited for something that could not be saved. */
export const refuseLoad = (
  model: Ready,
): {
  model: Ready;
  run: (ReturnType<typeof continueLoad>['run'][number] | ReturnType<typeof FindBases.make>)[];
} => {
  if (model.load.step !== 'waiting') {
    return { model, run: [] };
  }

  // The project on screen is removed by now, so there is nothing to stay with.
  if (model.load.start) {
    return continueLoad(model, true);
  }

  const load = { ...Struct.omit(model.load, ['removes']), step: 'none' as const };
  const refused = { ...model, load, reached: '', loadProblem: refusalOf(model.load) };

  return { model: refused, run: listAgain(refused) };
};

/** Forgets a worktree that does not open after all, with what was said about its base. */
export const stayHere = (load: Ready['load']): Ready['load'] =>
  load.folder === undefined ? load : Struct.omit(load, ['folder', 'left']);

const beginLoad = (model: Ready, view: View) => {
  // A mark can fail each time, such as on a full disk, and must not stop every load.
  const load = { ...model.load, view };
  const skipsUnsaved = model.loadProblem === refusalOf(load);
  const isReading = view === 'newest' && load.removes === undefined;
  const reached = isReading ? 'Loading changes…' : model.reached;
  // Another worktree has its own branches to compare with.
  const listed = load.folder === undefined ? {} : { bases: undefined, basesProblem: undefined };

  const started = {
    ...model,
    ...listed,
    load,
    loadProblem: undefined,
    commentNotice: undefined,
    reached,
  };

  return continueLoad(started, skipsUnsaved);
};

/** Reads newer changes, or another view of those that are loaded. */
export const startLoad = (model: Ready, view: View = 'newest'): ReturnType<typeof continueLoad> => {
  if (model.load.step !== 'none') {
    return { model, run: [] };
  }

  // Going on after a load that was refused still leads to the worktree that was asked for.
  if (view === 'newest' && model.loadProblem === refusals.newest) {
    return beginLoad(model, view);
  }

  // Another view is of what is loaded, so it says nothing about a branch that was picked.
  const here = stayHere(model.load);
  const load = view === 'newest' ? here : Struct.omit(here, ['base']);

  return beginLoad({ ...model, load }, view);
};

/** Reads the review again for another default branch. A load that is under way starts over. */
export const loadDefault = (model: Ready): ReturnType<typeof continueLoad> => {
  // A load that was refused must not go on from here, because the reader asked for something else.
  const { load } = model;
  const next = load.step === 'none' ? stayHere(load) : load;

  return beginLoad({ ...model, load: next, loadProblem: undefined }, 'newest');
};

/** Loads the review against another branch. A load that is under way starts over. */
export const loadBase = (model: Ready, name: string | null): ReturnType<typeof continueLoad> => {
  // The list is of what is checked out now, and the button says so.
  const branch = model.newer?.branch ?? model.review.branch;
  const { repository } = model.review;

  const load = {
    ...Struct.omit(model.load, ['left', 'folder', 'removes']),
    base: { repository, branch, name },
  };

  return beginLoad({ ...model, load }, 'newest');
};

/** Whether a listed branch is the one of a review. A folder can have the name of a branch. */
const isBranchOf = (review: Ready['review'], { name, isDetached }: ListedBranch) =>
  name === nameReview(review) && isDetached === (review.branch === 'HEAD');

/** Loads another worktree. A load that is under way starts over. */
export const loadFolder = (model: Ready, folder: string): ReturnType<typeof continueLoad> => {
  const { review, load: before, switcher } = model;
  const listed = findListed(switcher, folder);
  // Another branch can be checked out in the same folder by now.
  const isUnchanged = listed === undefined || isBranchOf(review, listed);
  const isSame = folder === review.folder && isUnchanged;
  const isShown = isSame && before.step === 'none';
  // Both are about the review that the reader leaves.
  const load = { ...Struct.omit(model.load, ['left', 'base', 'removes']), folder };

  return isShown ? { model, run: [] } : beginLoad({ ...model, load }, 'newest');
};

/** Removes the project on screen, which takes its review along, so everything is saved first. */
export const removeShown = (model: Ready, project: string): ReturnType<typeof continueLoad> => {
  const load = { ...Struct.omit(model.load, ['left', 'base', 'folder']), removes: project };

  return beginLoad({ ...model, load }, 'newest');
};
