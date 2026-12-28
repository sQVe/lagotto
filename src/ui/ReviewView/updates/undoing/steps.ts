import { Equal } from 'effect';

import type { Lines } from '../../../../core/lineRanges.ts';
import { countLines, everyLine, noLines, removeLines } from '../../../../core/lineRanges.ts';
import type { Mark } from '../../../../core/review.ts';
import { plural } from '../../../../kit/plural.ts';
import { isQuiet } from '../../../whitespace.ts';
import type { Ready } from '../../definition.ts';

export type Step = Ready['past'][number];
export type Change = Step['files'][number];

const state = (model: Ready, index: number): Change['before'] => {
  const here = (file: { readonly index: number }) => file.index === index;

  return {
    viewed: model.viewed.includes(index),
    part: model.parts.find(here),
    replaced: model.replaced.find(here),
    changed: model.changed.includes(index),
    cleared: model.cleared.find(here),
  };
};

export const linesOf = (file: Change['before']): Lines =>
  file.viewed ? everyLine : (file.part?.lines ?? noLines);

const changedCount = (model: Ready, index: number, from: Change['before'], to: Change['after']) => {
  if (!from.viewed && !to.viewed) {
    const before = linesOf(from);
    const after = linesOf(to);

    return countLines(removeLines(before, after)) + countLines(removeLines(after, before));
  }

  const file = model.review.files[index];
  const counts = isQuiet(model, index) ? file?.quiet : file;
  const total = counts ? counts.additions + counts.deletions : 0;

  return from.part?.left ?? to.part?.left ?? total;
};

const firstLine = (marks: readonly (typeof Mark.Type)[], index: number) => {
  const lines = marks.find((mark) => mark.index === index)?.lines;
  const right = lines?.new[0]?.[0];
  const line = right ?? lines?.old[0]?.[0];

  return line === undefined
    ? undefined
    : { side: right === undefined ? ('left' as const) : ('right' as const), line };
};

export const readingLine = (model: Ready): Step['line'] => {
  const { reading, selected, review } = model;

  return reading && reading.path === review.files[selected]?.path ? reading.spot : undefined;
};

export const recordStep = (model: Ready, step: Step): Ready => ({
  ...model,
  past: [...model.past, step],
  future: [],
  undoable: [],
  justDeleted: 0,
});

export const remember = (
  before: Ready,
  model: Ready,
  marks: readonly (typeof Mark.Type)[],
  moved: readonly number[],
): Ready => {
  const indices = new Set([...marks.map((mark) => mark.index), ...moved]);
  const reordered = !Equal.equals(before.queue, model.queue);
  const files: Change[] = [];

  for (const index of indices) {
    const from = state(before, index);
    const to = state(model, index);

    const joined =
      before.queue.some((file) => file.index === index) !==
      model.queue.some((file) => file.index === index);

    const sorted = moved.includes(index) || joined;
    const queued = reordered && sorted;

    if (queued || !Equal.equals(from, to)) {
      const total = changedCount(before, index, from, to);
      const quiet = marks.some((mark) => mark.index === index && mark.quiet === true);

      files.push({ index, before: from, after: to, queued, total, quiet });
    }
  }

  if (files.length === 0) {
    return model;
  }

  const at = before.selected;

  const order = reordered
    ? { before: before.queue, after: model.queue }
    : { before: [], after: [] };

  return recordStep(model, {
    at,
    line: readingLine(before) ?? firstLine(marks, at),
    files,
    deleted: [],
    ...order,
  });
};

const subject = ({ before, after, total }: Change) => {
  const added = removeLines(linesOf(after), linesOf(before));
  const removed = removeLines(linesOf(before), linesOf(after));
  const amount = Math.min(total, countLines(added) + countLines(removed));

  if (amount > 0) {
    const count =
      amount === total ? plural(amount, 'line') : amount + ' of ' + plural(total, 'line');

    return count + (countLines(added) > 0 ? ' viewed' : ' unmarked');
  }

  if (before.viewed !== after.viewed) {
    return after.viewed ? 'Viewed' : 'Unmarked';
  }

  return undefined;
};

const describeMove = (step: Step, file: Change, name: string) => {
  const queued = step.after.find((item) => item.index === file.index);

  if (!queued) {
    return 'Moved ' + name + ' to Files';
  }

  if (!step.before.some((item) => item.index === file.index)) {
    return 'Added ' + name + ' to the queue';
  }

  return 'Moved ' + name + (queued.off ? ' to the end of the queue' : ' in the queue');
};

export const describeStep = (model: Ready, step: Step | undefined): string => {
  if (!step) {
    return '';
  }

  if (step.deleted.length > 0) {
    return plural(step.deleted.length, 'comment') + ' deleted';
  }

  const [file] = step.files;

  if (!file) {
    return '';
  }

  const name =
    step.files.length === 1
      ? (model.review.files[file.index]?.path ?? '')
      : plural(step.files.length, 'file');

  const mark = subject(file);

  if (mark !== undefined) {
    return step.files.length === 1 ? mark + ' in ' + name : 'Marks in ' + name;
  }

  if (file.after.cleared) {
    return 'Cleared ' + name;
  }

  return describeMove(step, file, name);
};

export const restoreQueue = (
  model: Pick<Ready, 'queue'>,
  step: Step,
  redo: boolean,
): Ready['queue'] => {
  const sorted = step.files.filter((file) => file.queued).map((file) => file.index);
  const moved = new Set(sorted);

  if (moved.size === 0) {
    return model.queue;
  }

  const order = redo ? step.after : step.before;
  const queue = model.queue.filter((file) => !moved.has(file.index));
  let at = queue.length;

  for (const file of order.toReversed()) {
    if (moved.has(file.index)) {
      queue.splice(at, 0, file);
    } else {
      const found = queue.findIndex((other) => other.index === file.index);

      if (found !== -1) {
        at = found;
      }
    }
  }

  return queue;
};
