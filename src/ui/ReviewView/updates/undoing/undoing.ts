import { Equal } from 'effect';

import { countLines, noLines, removeLines } from '../../../../core/lineRanges.ts';
import type { Mark } from '../../../../core/review.ts';
import { commands, redoWithY, undoLetter, hotkey } from '../../../commands.ts';
import { dropComments, undoDelete } from '../../../comments.ts';
import { leaveFinished } from '../../../narrowing.ts';
import { turnLines, withLeft, withUnsaved } from '../../../viewed.ts';
import { FocusDiff } from '../../browser.ts';
import { ReviewDefinition, ReviewMessage } from '../../definition.ts';
import type { Ready } from '../../definition.ts';
import { goToListed, moveTo, settle } from '../../moving.ts';
import { persist, rearrange, saveComments, tell } from '../../sending.ts';
import { describeStep, linesOf, restoreQueue } from './steps.ts';
import type { Change, Step } from './steps.ts';

const place = (model: Ready, step: Step): Ready => {
  const { at, line } = step;

  if (at === undefined || !model.listed.includes(at)) {
    return model;
  }

  const moved = moveTo(model, 'visit', at);

  return line ? { ...moved, act: 'line', line } : moved;
};

const restoreWhole = (model: Ready, index: number, to: Change['after']): Ready => {
  const other = (item: { readonly index: number }) => item.index !== index;
  const without = model.viewed.filter((item) => item !== index);
  const changed = model.changed.filter((item) => item !== index);

  return {
    ...model,
    viewed: to.viewed ? [...without, index] : without,
    changed: to.changed ? [...changed, index] : changed,
    parts: [...model.parts.filter(other), ...(to.part ? [to.part] : [])],
    replaced: [...model.replaced.filter(other), ...(to.replaced ? [to.replaced] : [])],
  };
};

const restoreRemaining = (
  model: Ready,
  from: Change['before'],
  to: Change['after'],
  index: number,
): Ready => {
  const earlier = from.part ?? to.part;

  if (!earlier || model.viewed.includes(index)) {
    return restoreWhole(model, index, to);
  }

  const current = model.parts.find((part) => part.index === index)?.lines ?? noLines;
  const missing = removeLines(earlier.lines, current);
  const lost = countLines(missing);

  if (lost === 0) {
    return restoreWhole(model, index, to);
  }

  const lines = removeLines(linesOf(to), missing);
  const left = (to.part?.left ?? 0) + lost;
  const part = countLines(lines) > 0 ? { index, lines, left } : undefined;

  return restoreWhole(model, index, { ...to, viewed: false, replaced: undefined, part });
};

const replayLines = (model: Ready, file: Change, from: Change['before'], count: number) => {
  const { index, total } = file;

  if (!file.before.part && !file.after.part) {
    return false;
  }

  const explicit = total > 0 && count === total;

  if (!explicit && !file.quiet) {
    return false;
  }

  if (model.viewed.includes(index)) {
    return false;
  }

  const current = model.parts.find((part) => part.index === index);

  return from.viewed || !Equal.equals(current, from.part);
};

const restoreMark = (model: Ready, file: Change, redo: boolean, marks: (typeof Mark.Type)[]) => {
  const { index, quiet } = file;
  const from = redo ? file.before : file.after;
  const to = redo ? file.after : file.before;

  if (from.viewed === to.viewed && Equal.equals(from.part, to.part)) {
    return model;
  }

  const before = linesOf(from);
  const after = linesOf(to);
  const viewed = countLines(removeLines(after, before)) > 0;
  const lines = viewed ? removeLines(after, before) : removeLines(before, after);

  const partial = !from.viewed && !to.viewed;
  const replay = replayLines(model, file, from, countLines(lines));

  if (partial || replay) {
    const picked = { index, lines, quiet };

    marks.push({ ...picked, viewed });

    return turnLines(model, [picked], viewed).model;
  }

  const whole = !from.part && !to.part;

  const mark = whole ? { index, viewed: to.viewed } : { index, viewed, lines, quiet };

  marks.push(mark);

  return restoreRemaining(model, from, to, index);
};

const restoreFile = (model: Ready, file: Change, redo: boolean, marks: (typeof Mark.Type)[]) => {
  const restored = restoreMark(model, file, redo, marks);

  if (Equal.equals(file.before.cleared, file.after.cleared)) {
    return restored;
  }

  const cleared = (redo ? file.after : file.before).cleared;
  const others = restored.cleared.filter((item) => item.index !== file.index);

  return { ...restored, cleared: cleared ? [...others, cleared] : others };
};

const applyFiles = (model: Ready, step: Step, redo: boolean) => {
  const marks: (typeof Mark.Type)[] = [];
  const before = leaveFinished(model);
  const start: Ready = { ...before, unsavedMarks: [] };

  const applied = step.files.reduce<Ready>(
    (current, file) => restoreFile(current, file, redo, marks),
    start,
  );

  const queue = restoreQueue(applied, step, redo);
  const turned = withLeft({ ...applied, queue, unsavedMarks: model.unsavedMarks });
  const { left, searches } = rearrange(before, turned);
  const next = settle(place(goToListed(before, left), step));
  const pending = withUnsaved(next, marks);

  const moved = step.files
    .filter((file) => file.queued || !Equal.equals(file.before.cleared, file.after.cleared))
    .map((file) => file.index);

  const waited = before.queue
    .filter((file) => moved.includes(file.index))
    .map((file) => file.index);

  const { saving, save } = persist(pending.model, pending.marks, moved, {
    otherwise: 'uncleared',
    waited,
  });

  return { model: saving, run: [...searches, save] };
};

const applyComments = (model: Ready, step: Step, redo: boolean) => {
  const deleted = model.comments.filter((comment) => step.deleted.includes(comment.id));
  const changed = redo ? dropComments(model, deleted) : undoDelete(model);
  const justDeleted = redo ? 0 : Math.max(0, model.justDeleted - step.deleted.length);
  const focus = model.justDeleted > 0 && justDeleted === 0 ? [FocusDiff.make({})] : [];
  const saved = saveComments(place({ ...changed, justDeleted }, step));

  return { model: saved.model, run: [...saved.saving, ...focus] };
};

export const nextRedo = ({ future, comments }: Ready): { step: Step | undefined; left: number } => {
  for (let offset = future.length - 1; offset >= 0; offset--) {
    const step = future[offset];

    if (!step) {
      continue;
    }

    if (step.deleted.length === 0) {
      return { step, left: offset };
    }

    const present = comments
      .filter((comment) => comment.text.trim() !== '')
      .map((comment) => comment.id);

    const ids = new Set(present);
    const deleted = step.deleted.filter((id) => ids.has(id));

    if (deleted.length > 0) {
      return { step: { ...step, deleted }, left: offset };
    }
  }

  return { step: undefined, left: 0 };
};

const travel = (model: Ready, redo: boolean) => {
  const { past, future } = model;
  const { step, left } = redo ? nextRedo(model) : { step: past.at(-1), left: past.length - 1 };

  if (!step) {
    const words = redo ? 'Nothing to redo' : 'Nothing to take back';

    return { model: tell(model, words), run: [] };
  }

  const next =
    step.deleted.length > 0
      ? applyComments(model, step, redo)
      : applyFiles({ ...model, justDeleted: 0 }, step, redo);

  const moved = {
    ...next.model,
    undoable: [],
    past: redo ? [...past, step] : past.slice(0, -1),
    future: redo ? future.slice(0, left) : [...future, step],
  };

  const words = (redo ? 'Redid: ' : 'Undid: ') + describeStep(model, step);

  return { model: tell(moved, words), run: next.run };
};

export const undoingUpdates = {
  PickedUndo: ReviewDefinition.update('PickedUndo', (context) => {
    if (context.model.state !== 'ready') {
      return context.model;
    }

    const { model, run } = travel(context.model, false);

    return context.set(model).run(...run);
  }),
  PickedRedo: ReviewDefinition.update('PickedRedo', (context) => {
    if (context.model.state !== 'ready') {
      return context.model;
    }

    const { model, run } = travel(context.model, true);

    return context.set(model).run(...run);
  }),
};

export const historyKeys = [
  ...[commands.redo, redoWithY].flatMap((command) =>
    hotkey(command, ReviewMessage.PickedRedo(), { whileTyping: false }),
  ),
  ...[commands.undo, undoLetter].flatMap((command) =>
    hotkey(command, ReviewMessage.PickedUndo(), { whileTyping: false }),
  ),
];
