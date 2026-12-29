import type { LineRange } from '../../core/lineRanges.ts';
import { hasLeft, leaveDiff } from '../beside/beside.ts';
import type { Spot } from '../DiffView/DiffView.ts';
import { fileAlone, giveWay, reachable, select, showsCurrent } from '../fileSelection.ts';
import { isSearching, leaveFinished, narrow, pinsDone } from '../narrowing.ts';
import type { Narrowed } from '../narrowing.ts';
import { doneIn } from '../viewed.ts';
import type { Ready } from './definition.ts';

/** A file counts as updated until the reader has been there and moves on. */
export const updatedAfter = (
  { selected, updated }: Pick<Ready, 'selected' | 'updated'>,
  index: number,
): readonly number[] =>
  index !== selected && updated.includes(selected)
    ? updated.filter((other) => other !== selected)
    : updated;

export const moveTo = (
  model: Ready,
  act:
    | 'visit'
    | 'open'
    | 'match'
    | 'pick'
    | 'file'
    | 'part'
    | 'select'
    | 'first'
    | 'last'
    | 'comment',
  index: number,
): Ready => ({
  // What the reader does at the current file must not move it.
  ...(index === model.selected ? model : leaveFinished(model, index)),
  selected: index,
  leftFor: index === model.selected ? model.leftFor : [],
  updated: updatedAfter(model, index),
  act,
  target: index,
  wentTo: index,
  sequence: model.sequence + 1,
});

/** Goes on by itself, which does not keep the reader from the file that a filter left out. */
const moveOn = (model: Ready, act: 'visit' | 'pick', index: number): Ready => ({
  ...moveTo(model, act, index),
  leftFor: model.leftFor.filter((other) => other !== index),
});

const recentAfter = (
  { selected, recent }: Pick<Ready, 'selected' | 'recent'>,
  index: number,
): readonly number[] => {
  const others = recent.filter((other) => other !== selected && other !== index);

  return selected === index ? recent : [selected, ...others];
};

/**
 * Filters or searches in another way. A picked file that the filter left out goes again, but a done
 * one that the reader went to stays in the diff.
 */
export const refilter = (
  model: Ready,
  change: Partial<Omit<Narrowed, 'review' | 'choices' | 'pinned'>>,
): Ready => {
  const kept = narrow(model, change);

  return pinsDone(model) && kept.outside === undefined
    ? kept
    : narrow(model, { ...change, pinned: undefined });
};

/**
 * Ends a search. A done file that the reader went to stays in the diff. One that a search by name
 * only showed goes, and so does a selected one once it is no longer selected. Spaces search for
 * nothing, but have to stay in the field while the reader types.
 */
export const endSearch = (model: Ready, spaces = ''): Ready => {
  const { listed, selected, selection, wentTo } = model;
  const isThere = wentTo === selected && model.leftFor.length === 0;
  const isDone = listed.includes(selected) && doneIn(model).has(selected);

  const pinned = isDone && isThere && selection.length === 0 ? selected : model.pinned;

  return narrow(model, { query: spaces, pinned });
};

/** Lets a done file go once the reader goes to another one, also from a search that shows both. */
const leaveDone = (model: Ready, index: number): Ready =>
  pinsDone(model) && model.pinned !== index ? narrow(model, { pinned: undefined }) : model;

/** Goes to a file, out of the selection, the search and the filter when those leave it out. */
export const openFile = (current: Ready, index: number): Ready => {
  const opened = { ...current, leftFor: [] };
  const recent = recentAfter(opened, index);
  const stays = opened.selection.length === 0 || opened.selection.includes(index);
  const kept = stays ? opened : select(opened, []);
  const model = leaveDone(kept, index);
  // A viewed file is closed, and whoever goes to it wants to read it.
  const act = doneIn(model).has(index) ? 'open' : 'visit';

  if (model.listed.includes(index)) {
    return moveTo({ ...model, recent }, act, index);
  }

  const pinned = narrow(model, { pinned: index });

  const revealed = pinned.listed.includes(index)
    ? pinned
    : narrow(model, { query: '', pinned: index });

  return moveTo({ ...revealed, recent }, act, index);
};

/** Goes to something in a file. In the current one, the reader does not leave for another file. */
export const goInto = (model: Ready, index: number): Ready => ({
  ...openFile(model, index),
  leftFor: index === model.selected ? model.leftFor : [],
});

/** Goes to a line of a file, also when the file is closed or left out. */
const goToLine = (model: Ready, index: number, line: typeof Spot.Type): Ready => ({
  ...goInto(model, index),
  act: 'line',
  line,
});

/** Moves the diff for something in the area, which Back undoes. */
export const moveDiff = (
  model: Ready,
  index: number,
  line: typeof Spot.Type,
  by: string,
): Ready => {
  const { beside, selected } = model;
  const next = goToLine(model, index, line);

  return hasLeft(beside, by)
    ? next
    : { ...next, act: 'leave', beside: leaveDiff(beside, selected, by) };
};

/** Goes to lines of a file and selects them. A deleted file has only old ones. */
export const goToLines = (model: Ready, index: number, [line, to]: LineRange): Ready => {
  const side = model.review.files[index]?.status === 'D' ? 'left' : 'right';

  return moveDiff(model, index, { side, line, to, opens: true }, 'lines ' + index + ':' + line);
};

export const goToFirst = (model: Ready): Ready => {
  const [first] = model.listed;

  return first === undefined || model.listed.includes(model.selected)
    ? model
    : moveTo(model, 'visit', first);
};

/** A file that is still listed, or else the one after it, if any is left. */
const nearestListed = (model: Ready, index: number): number | undefined => {
  const { sorted, order, listed } = model;
  const isListed = new Set(listed);
  // A file that is done is last in the tree, so go on from where it was.
  const files = doneIn(model).has(index) ? sorted : order;

  return files.slice(files.indexOf(index)).find((other) => isListed.has(other)) ?? listed.at(-1);
};

/** Lets the reader stay in a file that is still listed, or goes on to the one after it. */
export const goToNearest = (model: Ready): Ready => {
  const near = nearestListed(model, model.selected);

  return near === undefined || near === model.selected ? model : moveOn(model, 'visit', near);
};

/**
 * Shows a file when each shows alone, also after the current one left the list. One file selected is
 * then the same as going to it, so the selection ends.
 */
export const settle = (found: Ready): Ready => {
  const { visiting } = found;
  // The diff shows only the done file, also after a search went elsewhere.
  const model = visiting === undefined ? found : { ...found, selected: visiting };

  if (!model.choices.oneFile) {
    return { ...model, leftFor: [] };
  }

  const alone = fileAlone(model);

  if (alone === undefined) {
    return showsCurrent(model) ? goToNearest(model) : { ...model, leftFor: [] };
  }

  const freed = select(model, []);
  const isAway = alone !== model.selected && freed.listed.includes(alone);

  return isAway ? moveTo(freed, 'visit', alone) : goToNearest(freed);
};

/** Whether a filter or search still leaves a file out. A viewed one does not come back with the rest. */
const isLeftOut = (model: Ready, index: number): boolean =>
  isSearching(model) || model.hidden.includes(index);

/**
 * Settles after another filter or search. A file that it leaves out gives way to the nearest one, and
 * comes back once it is listed again. The diff finds the line there, so this is no visit.
 */
export const settleFilter = (found: Ready): Ready => {
  const { selected, listed, leftFor, visiting } = found;

  if (visiting !== undefined || !showsCurrent(found)) {
    return settle(found);
  }

  const back = leftFor.find((index) => listed.includes(index));
  const stays = back === undefined && listed.includes(selected);
  const near = back ?? (stays ? selected : nearestListed(found, leftFor[0] ?? selected));

  if (near === undefined || near === selected) {
    return { ...found, leftFor: leftFor.filter((index) => isLeftOut(found, index)) };
  }

  const left =
    back === undefined ? [...leftFor, selected] : leftFor.slice(0, leftFor.indexOf(back));

  return { ...found, selected: near, leftFor: left };
};

/** Goes to a file that is still listed. With the last one viewed and hidden, nothing is. */
export const goOn = (model: Ready, act: 'pick' | 'visit', index: number): Ready =>
  model.listed.includes(index) ? moveOn(leaveDone(model, index), act, index) : model;

/** Stays with the file on screen while it is listed, and goes to the first one otherwise. */
export const goToListed = (before: Pick<Ready, 'listed' | 'selected'>, model: Ready): Ready => {
  const { listed, selected } = model;
  const isListed = listed.includes(selected);

  if (isListed && before.listed.includes(selected)) {
    return model;
  }

  const next = isListed ? selected : listed[0];

  return next === undefined ? model : goOn(model, 'visit', next);
};

/** Goes from a done file back to where the reader was, or to the nearest file that is left. */
export const leaveVisit = (model: Ready): Ready => {
  const left = narrow(model, { pinned: undefined });
  const isListed = new Set(left.listed);
  const before = model.recent.find((index) => isListed.has(index));

  return before === undefined ? goToNearest(left) : moveTo(left, 'visit', before);
};

/** Keeps the reader at a place that a list led to, after something that does not move them. */
export const stayPlaced = (model: Ready, next: Ready): Ready =>
  model.placed === model.sequence ? { ...next, placed: next.sequence } : next;

/** Asks the diff for something that leaves the reader where they are. */
export const askDiff = (
  model: Ready,
  act: 'copy' | 'copyPlace' | 'locate' | 'name',
  target: number = model.target,
): Ready => stayPlaced(model, { ...model, act, target, sequence: model.sequence + 1 });

export const stepChange = (model: Ready, direction: 1 | -1): Ready => ({
  ...model,
  act: 'step' as const,
  target: direction,
  sequence: model.sequence + 1,
});

export const centerChange = (model: Ready): Ready =>
  stayPlaced(model, { ...model, act: 'center', sequence: model.sequence + 1 });

export const scrollHalf = (model: Ready, direction: 1 | -1): Ready => ({
  ...model,
  act: 'half',
  target: direction,
  sequence: model.sequence + 1,
});

/** Goes to the end of the diff (1) or its start (-1), which Back undoes. */
export const leaveForEnd = (model: Ready, direction: 1 | -1): Ready => ({
  ...model,
  act: 'leaveForEnd',
  target: direction,
  sequence: model.sequence + 1,
  beside: leaveDiff(model.beside, model.selected, 'end'),
});

export const stepFile = (
  model: Ready,
  distance: number,
  act: 'visit' | 'first' | 'last' = 'visit',
): Ready => {
  if (model.visiting !== undefined) {
    return leaveVisit(model);
  }

  const files = reachable(model);
  const next = files[files.indexOf(model.selected) + distance];

  return next === undefined ? model : moveTo(leaveDone(giveWay(model, next), next), act, next);
};

/** Goes to the next or previous file for the reader, which Back undoes. */
export const leaveForFile = (model: Ready, distance: 1 | -1): Ready => {
  const { selected } = model;
  const next = stepFile(model, distance);

  return next.selected === selected
    ? next
    : { ...next, act: 'leaveForFile', beside: leaveDiff(next.beside, selected, 'file') };
};

/** Goes on while the key is held down. Back undoes the whole hold, as nobody reads on the way. */
export const holdForFile = (model: Ready, distance: 1 | -1): Ready => {
  const wasStep = model.act === 'leaveForFile' || model.act === 'visit';

  return wasStep && hasLeft(model.beside, 'file')
    ? stepFile(model, distance)
    : leaveForFile(model, distance);
};
