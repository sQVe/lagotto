import type { ChoiceChanges } from '../../core/choices/choices.ts';
import { applyChanges } from '../../core/choices/choices.ts';
import type { Mark } from '../../core/review.ts';
import { isSearchable } from '../../core/textPattern.ts';
import { startSave } from '../comments.ts';
import { giveWay, select, shownFiles } from '../fileSelection.ts';
import { narrow, searchedIn } from '../narrowing.ts';
import { moveFiles, placesOf } from '../queue.ts';
import { sayAgain } from '../reload/announce.ts';
import { doneIn, isWaiting, withUnsaved } from '../viewed.ts';
import { isQuiet } from '../whitespace.ts';
import type { Load, Ready } from './definition.ts';
import { SaveChoices, SaveComments, SaveMarks, SearchText } from './host.ts';
import { goOn, goToNearest, leaveVisit, settle } from './moving.ts';
import { forProject, renameAll } from './projectChoices.ts';
import { remember } from './updates/undoing/steps.ts';

type Searches = readonly ReturnType<typeof SearchText.make>[];

/** Tells the reader something until the next key. The same words show again after the same key. */
export const tell = (model: Ready, words: string): Ready => ({
  ...model,
  told: sayAgain(words, model.told ?? ''),
});

export const choose = (
  model: Ready,
  changes: typeof ChoiceChanges.Type,
): { chosen: Ready; save: ReturnType<typeof SaveChoices.make> } => {
  const unsaved = applyChanges(model.unsaved, forProject(model, changes));
  const choices = applyChanges(model.choices, changes);
  const { repositories } = model;

  return {
    chosen: {
      ...model,
      choices,
      repositories: changes.names ? renameAll(repositories, choices.names) : repositories,
      unsaved: {},
      saving: [...model.saving, unsaved],
    },
    save: SaveChoices.make({ changes: unsaved }),
  };
};

export const searchesFor = (model: Ready): Searches => {
  const { text, opened } = model;

  if (!isSearchable(text)) {
    return [];
  }

  const { files, hidden } = searchedIn(model);
  const quiet = [...files, ...hidden].filter((index) => isQuiet(model, index));

  return [SearchText.make({ query: text, files, hidden, opened, quiet })];
};

const hasSame = (some: readonly number[], others: readonly number[]) => {
  const known = new Set(others);

  return some.length === others.length && some.every((index) => known.has(index));
};

/** A text search covers only the files that the filter leaves, so it starts again when those change. */
export const searchesAfter = (before: Ready, model: Ready): Searches => {
  const isListedSame = before.finishing === model.finishing;
  const isSame = isListedSame && hasSame(searchedIn(before).files, searchedIn(model).files);

  return isSame ? [] : searchesFor(model);
};

/**
 * Lists the files again after some moved. A file that was just viewed leaves the diff. Shift selects
 * from the current file then, because a range from the old place would run across the lists.
 */
export const rearrange = (
  before: Pick<Ready, 'viewed' | 'queue' | 'cleared'>,
  turned: Ready,
): { left: Ready; searches: Searches } => {
  const { viewed, queue, cleared, pinned } = turned;
  const isPlaced = queue === before.queue && cleared === before.cleared;

  if (isPlaced && hasSame(viewed, before.viewed)) {
    return { left: turned, searches: [] };
  }

  // Marking a cleared file as viewed finishes it too, although it is in Done already.
  const isViewed = viewed.some((index) => index === pinned && !before.viewed.includes(index));
  const wasCleared = before.cleared.some((file) => file.index === pinned && !file.changed);
  const isCleared = cleared.some((file) => file.index === pinned && !file.changed) && !wasCleared;

  const kept = isViewed || isCleared ? undefined : pinned;
  const left = narrow({ ...turned, anchor: [] }, { pinned: kept });

  return { left, searches: searchesFor(left) };
};

/** Goes on from a file that was marked or moved. Without one to go to, the reader stays. */
export const goAfter = (
  before: Ready,
  turned: Ready,
  { act, from, to }: { act: 'pick' | 'visit'; from: number; to: number | undefined },
): { moved: Ready; searches: Searches } => {
  if (before.visiting === from) {
    const { left, searches } = rearrange(before, turned);

    if (left.visiting === from) {
      return { moved: left, searches };
    }

    if (doneIn(left).has(from)) {
      return { moved: leaveVisit(left), searches };
    }

    // Within a file, the diff goes to the next change itself.
    return { moved: to === undefined ? left : goOn(left, 'visit', from), searches };
  }

  const isShown = shownFiles(before).includes(from);
  const followed = isShown && to !== undefined ? giveWay(turned, to) : turned;
  const { left, searches } = rearrange(before, followed);
  const gone = isShown && to !== undefined ? goOn(left, act, to) : left;
  const moved = settle(gone);

  return { moved, searches: followed === turned ? searches : searchesFor(moved) };
};

/** A version that is being read can lack what is saved now, so it is read again after. */
const readAfterSave = (load: typeof Load.Type): typeof Load.Type =>
  load.step === 'reading' ? { ...load, step: 'waiting' } : load;

/** Saves marks and moves, together with the moves that could not be saved before. */
export const persist = (
  model: Ready,
  marks: readonly (typeof Mark.Type)[],
  moved: readonly number[] = [],
  { waited = [], ...how }: Parameters<typeof placesOf>[2] = {},
): { saving: Ready; save: ReturnType<typeof SaveMarks.make> } => {
  const places = placesOf(model, [...model.unsavedPlaces, ...moved], {
    ...how,
    waited: [...model.unsavedWaited, ...waited],
  });

  const save = SaveMarks.make({ marks, ...(places.length > 0 ? { places } : {}) });

  const counted = { ...model, saves: model.saves + 1, load: readAfterSave(model.load) };

  return { saving: { ...counted, unsavedPlaces: [], unsavedWaited: [] }, save };
};

export const saveChanges = (
  before: Ready,
  ...args: Parameters<typeof persist>
): ReturnType<typeof persist> => {
  const { saving, save } = persist(...args);

  return { saving: remember(before, saving, args[1], args[2] ?? []), save };
};

/** Puts files in a list together. A keyboard sort keeps the selection for the next press. */
export const moveTogether = (
  model: Ready,
  {
    files,
    keepSelection = false,
    ...place
  }: { readonly files: readonly number[]; readonly keepSelection?: boolean } & Parameters<
    typeof moveFiles
  >[2],
): { next: Ready; sends: readonly (Searches[number] | ReturnType<typeof SaveMarks.make>)[] } => {
  const picked = new Set(files);
  const inOrder = model.order.filter((index) => picked.has(index));
  const { model: turned, marks, moved } = moveFiles(model, inOrder, place);

  if (moved.length === 0) {
    return { next: model, sends: [] };
  }

  const isMany = model.selection.length > 1 && model.selection.some((index) => picked.has(index));
  const freed = isMany && !keepSelection ? select(turned, []) : turned;
  const { left, searches } = rearrange(model, freed);
  const { visiting } = model;
  const isBack = visiting !== undefined && !doneIn(left).has(visiting);
  const near = isBack ? goOn(left, 'visit', visiting) : goToNearest(left);
  // Also those in the queue that a filter hides.
  const waited = moved.filter((index) => isWaiting(model, index));
  const { saving, save } = saveChanges(model, settle(near), marks, moved, { waited });
  const undoable = place.to === 'done' ? moved : [];

  // The eye sees where a file lands, and a screen reader has to hear it.
  const visible = saving.sections.find(({ name }) => name === 'Queue')?.files ?? [];
  const at = visible.findIndex((index) => picked.has(index)) + 1;
  const where = at + ' of ' + visible.length + ' in queue';
  const reached = at > 0 ? sayAgain(where, model.reached) : model.reached;

  return {
    next: { ...saving, undoable, reached },
    sends: [...searches, save],
  };
};

/** Puts several files in the queue off, in their order. */
export const putOffTogether = (
  model: Ready,
  files: readonly number[],
): { next: Ready; sends: readonly (Searches[number] | ReturnType<typeof SaveMarks.make>)[] } => {
  const picked = new Set(files);
  const waiting = model.waiting.filter((index) => picked.has(index));

  if (waiting.length === 0 || waiting.length === model.waiting.length) {
    return { next: model, sends: [] };
  }

  const others = model.queue.filter(({ index }) => !waiting.includes(index));
  const queue = [...others, ...waiting.map((index) => ({ index, off: true }))];
  const isSelected = model.selection.some((index) => picked.has(index));
  const turned = { ...model, queue };
  const freed = isSelected ? select(turned, []) : turned;
  const { left, searches } = rearrange(model, freed);
  const { model: near, marks } = withUnsaved(settle(goToNearest(left)), []);
  const { saving, save } = saveChanges(model, near, marks, waiting);

  return { next: saving, sends: [...searches, save] };
};

/** Saves what changed, unless a save is under way that goes on with it. */
export const saveComments = (
  changed: Ready,
): { model: Ready; saving: ReturnType<typeof SaveComments.make>[] } => {
  const { model, saves } = startSave({ ...changed, load: readAfterSave(changed.load) });

  return { model, saving: saves.map((comments) => SaveComments.make({ comments })) };
};
