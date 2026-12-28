import { Equal } from 'effect';

import { countLines, holdsLine, linesFrom } from '../../../core/lineRanges.ts';
import type { Marks } from '../../../core/review.ts';
import type { SameFiles } from '../../reload/sameFiles.ts';
import type { Ready } from '../definition.ts';
import { linesOf, restoreQueue } from '../updates/undoing/steps.ts';
import type { Step, Change } from '../updates/undoing/steps.ts';

type Matches = NonNullable<(typeof Marks.Type)['carried']>[number]['lines'];

const carryState = (
  state: Change['before'],
  index: number,
  matches: Matches | undefined,
  changed: boolean,
): Change['before'] => {
  const cleared = !changed && state.cleared ? { ...state.cleared, index } : undefined;

  if (!matches) {
    return {
      ...state,
      cleared,
      part: state.part && { ...state.part, index },
      replaced: state.replaced && { ...state.replaced, index },
    };
  }

  const old = linesOf(state);

  const kept = matches.filter(([from]) => {
    const side = from < 0 ? old.old : old.new;

    return holdsLine(side, Math.abs(from));
  });

  const removed = kept.flatMap(([, to]) => (to < 0 ? [-to] : []));
  const added = kept.flatMap(([, to]) => (to > 0 ? [to] : []));

  const lines = linesFrom(
    removed.toSorted((a, b) => a - b),
    added.toSorted((a, b) => a - b),
  );

  const part = countLines(lines) > 0 ? { index, lines, left: 0 } : undefined;

  return { ...state, cleared, viewed: false, part, replaced: undefined };
};

export const moveQueue = (queue: Step['before'], same: SameFiles): Ready['queue'] =>
  queue.flatMap((file) => {
    const index = same.now(file.index);

    return index === undefined ? [] : [{ ...file, index }];
  });

export const historyAfter = (
  model: Ready,
  same: SameFiles,
  marks: Pick<typeof Marks.Type, 'carried'>,
  files: Ready['review']['files'],
  sameSnapshot = false,
): Pick<Ready, 'past' | 'future'> => {
  const carried = new Map(marks.carried?.map((item) => [item.index, item.lines]));

  const changedAt = (from: number, to: number) => {
    const previous = model.review.files[from];

    return previous?.version !== files[to]?.version;
  };

  const matchesFor = (file: Change, index: number, differentDiff: boolean) => {
    const target = files[index];
    const wholeFile = file.total === 0 && target?.additions === 0 && target.deletions === 0;
    const translate = differentDiff && !wholeFile;

    return carried.get(file.index) ?? (translate ? [] : undefined);
  };

  const moveFile = (file: Change): Change[] => {
    const index = same.now(file.index);

    if (index === undefined) {
      return [];
    }

    const differentDiff = changedAt(file.index, index);
    const changed = !sameSnapshot && differentDiff;

    if (changed && file.total === 0 && !file.queued) {
      return [];
    }

    const matches = matchesFor(file, index, differentDiff);
    const before = carryState(file.before, index, matches, changed);
    const after = carryState(file.after, index, matches, changed);

    if (matches && Equal.equals(before, after) && !file.queued) {
      return [];
    }

    return [{ ...file, index, before, after }];
  };

  const move = (step: Step): Step[] => {
    const moved = step.files.flatMap(moveFile);

    if (moved.length === 0 && step.deleted.length === 0) {
      return [];
    }

    const at = step.at === undefined ? undefined : same.now(step.at);
    const { line } = step;
    const matches = step.at === undefined ? undefined : carried.get(step.at);

    const found = matches?.find(
      ([from]) => from === (line?.side === 'left' ? -line.line : line?.line),
    );

    const carriedLine = found && line ? { ...line, line: Math.abs(found[1]) } : undefined;
    const spot = matches ? carriedLine : line;

    return [
      {
        ...step,
        at,
        line: spot,
        files: moved,
        before: moveQueue(step.before, same),
        after: moveQueue(step.after, same),
      },
    ];
  };

  return { past: model.past.flatMap(move), future: model.future.flatMap(move) };
};

/** The next file in the queue can be missing from the view of only new edits. */
export const withWholeQueue = (
  initial: Ready['queue'],
  steps: Pick<Ready, 'past' | 'future'>,
): Pick<Ready, 'past' | 'future'> => {
  let queue = initial;

  const include = (step: Step) => {
    if (!step.files.some((file) => file.queued)) {
      return step;
    }

    const before = queue;

    queue = restoreQueue({ queue }, step, true);

    return { ...step, before, after: queue };
  };

  const past = steps.past.map(include);

  return { past, future: steps.future.toReversed().map(include).toReversed() };
};
