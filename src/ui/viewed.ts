import type { Html } from 'effect/ui/html';

import { addLines, countLines, everyLine, noLines, removeLines } from '../core/lineRanges.ts';
import type { Lines } from '../core/lineRanges.ts';
import type { Cleared, Mark, Part, Queued } from '../core/review.ts';
import { isQuiet } from './whitespace.ts';
import type { Hiding } from './whitespace.ts';

type Marks = readonly (typeof Mark.Type)[];

interface Picked {
  readonly index: number;
  readonly lines: Lines;
  /** Whether they were picked while the file hid whitespace changes. */
  readonly quiet?: boolean;
}

interface Viewing extends Hiding {
  readonly review: {
    readonly files: readonly (Hiding['review']['files'][number] & {
      readonly additions: number;
      readonly deletions: number;
    })[];
  };
  readonly listed: readonly number[];
  readonly viewed: readonly number[];
  readonly parts: readonly (typeof Part.Type)[];
  /** What was viewed of a file before all of it was, so that taking its mark back keeps that. */
  readonly replaced: readonly (typeof Part.Type)[];
  readonly changed: readonly number[];
  /** The files to review, in order. */
  readonly queue: readonly (typeof Queued.Type)[];
  readonly cleared: readonly (typeof Cleared.Type)[];
  readonly unsavedMarks: Marks;
}

interface Turned<M> {
  readonly model: M;
  readonly marks: Marks;
  /** The file to go on to. */
  readonly next: number | undefined;
  /** The file that takes the place on screen, for who stays there. */
  readonly below: number | undefined;
}

export const isWaiting = ({ queue }: Pick<Viewing, 'queue'>, index: number): boolean =>
  queue.some((queued) => queued.index === index);

/** The files that nobody has to look at again: those viewed, and those cleared that did not change. */
export const doneIn = ({
  viewed,
  cleared,
}: Pick<Viewing, 'viewed' | 'cleared'>): ReadonlySet<number> => {
  const unread = cleared.filter(({ changed }) => !changed);

  return new Set([...viewed, ...unread.map(({ index }) => index)]);
};

/** The next file that is not done in the order listed, and from the start again after the last. */
const nextListed = (model: Pick<Viewing, 'listed' | 'viewed' | 'cleared'>, index: number) => {
  const { listed } = model;
  const done = doneIn(model);
  const place = listed.indexOf(index);
  const after = listed.slice(place + 1);
  const before = listed.slice(0, Math.max(0, place));

  return [...after, ...before].find((other) => !done.has(other));
};

/** The file that takes the place of another on screen: the one below it, or else the one above. */
const nextOnScreen = (model: Pick<Viewing, 'listed' | 'viewed' | 'cleared'>, index: number) => {
  const { listed } = model;
  const done = doneIn(model);
  const place = listed.indexOf(index);
  const below = listed.slice(place + 1).find((other) => !done.has(other));

  return below ?? listed.slice(0, Math.max(0, place)).findLast((other) => !done.has(other));
};

/** The next file in Files, in the order listed and from the start again after the last. */
export const nextInFiles = (
  model: Pick<Viewing, 'listed' | 'viewed' | 'queue' | 'cleared'>,
  index: number,
): number | undefined => {
  const { listed, queue } = model;
  const waiting = new Set(queue.map((queued) => queued.index));

  return nextListed({ ...model, listed: listed.filter((other) => !waiting.has(other)) }, index);
};

/** The next file to read: one in the same list, or else one in the other. */
export const nextUnviewed = (
  model: Pick<Viewing, 'listed' | 'viewed' | 'queue' | 'cleared'>,
  index: number,
  wasWaiting: boolean,
): number | undefined => {
  const { listed, queue } = model;
  const done = doneIn(model);
  const shown = new Set(listed);

  const first = queue.find((queued) => {
    const isOther = queued.index !== index && shown.has(queued.index);

    return isOther && !done.has(queued.index);
  });

  const inFiles = nextInFiles(model, index);

  return wasWaiting ? (first?.index ?? inFiles) : (inFiles ?? first?.index);
};

/** The changed lines of a file with two diffs: those on screen, and those of either diff. */
const changesOf = (model: Viewing, index: number, hides = isQuiet(model, index)) => {
  const quiet = model.review.files[index]?.quiet;

  return (
    quiet && {
      drawn: hides ? quiet.shown : quiet.all,
      either: addLines(quiet.shown, quiet.all),
    }
  );
};

/** How many changed lines on screen are not viewed. */
const leftOf = (model: Viewing, index: number, viewed: Lines) => {
  const changes = changesOf(model, index);

  if (changes) {
    return countLines(removeLines(changes.drawn, viewed));
  }

  const { additions = 0, deletions = 0 } = model.review.files[index] ?? {};

  return additions + deletions - countLines(viewed);
};

/** Counts what is left of each file again, after its whitespace changes hide or show. */
export const withLeft = <M extends Viewing>(model: M): M => ({
  ...model,
  parts: model.parts.map((part) =>
    model.review.files[part.index]?.quiet
      ? { ...part, left: leftOf(model, part.index, part.lines) }
      : part,
  ),
});

const viewedOf = (model: Viewing, index: number) => {
  if (model.viewed.includes(index)) {
    return { lines: everyLine, left: 0 };
  }

  return (
    model.parts.find((part) => part.index === index) ?? {
      lines: noLines,
      left: leftOf(model, index, noLines),
    }
  );
};

const isWhole = ({ lines }: typeof Mark.Type) => lines === undefined;

/** Whether a mark that is saved says all that another one says. */
const covers = (saved: typeof Mark.Type, mark: typeof Mark.Type) => {
  const isAlike = saved.index === mark.index && saved.viewed === mark.viewed;
  const missing = removeLines(mark.lines ?? everyLine, saved.lines ?? everyLine);
  // Without the lines that were hidden, the same lines can leave a file unfinished.
  const canFinish = isWhole(saved) || saved.quiet === true || mark.quiet !== true;

  return isAlike && canFinish && countLines(missing) === 0;
};

/** Says again what a mark was about. The reader can have changed it since. */
const restate = (model: Viewing, mark: typeof Mark.Type): Marks => {
  const { index } = mark;
  const lines = mark.lines ?? everyLine;
  const quiet = mark.quiet === true ? { quiet: true } : {};
  const missing = removeLines(lines, viewedOf(model, index).lines);
  const kept = removeLines(lines, missing);

  if (isWhole(mark) && [missing, kept].some((some) => countLines(some) === 0)) {
    return [{ index, viewed: countLines(missing) === 0 }];
  }

  return [
    { index, viewed: false, lines: missing, ...quiet },
    { index, viewed: true, lines: kept, ...quiet },
  ].filter((other) => countLines(other.lines) > 0);
};

/** Adds the marks that could not be saved before to new ones, and takes them off the model. */
export const withUnsaved = <M extends Viewing>(
  model: M,
  marks: Marks,
): { model: M; marks: Marks } => {
  const replaced = marks.filter(isWhole).map(({ index }) => index);
  const whole = new Set(replaced);
  const unsaved = model.unsavedMarks.filter(({ index }) => !whole.has(index));

  return {
    model: { ...model, unsavedMarks: [] },
    marks: [...unsaved.flatMap((mark) => restate(model, mark)), ...marks],
  };
};

/** Forgets that a file was cleared, because the reader looks at it after all. */
export const withoutCleared = <M extends Viewing>(model: M, index: number): M =>
  model.cleared.some((file) => file.index === index)
    ? { ...model, cleared: model.cleared.filter((file) => file.index !== index) }
    : model;

const setWhole = <M extends Viewing>(model: M, index: number, adding: boolean): M => {
  const others = model.viewed.filter((other) => other !== index);

  return {
    ...withoutCleared(model, index),
    viewed: adding ? [...others, index] : others,
    parts: model.parts.filter((part) => part.index !== index),
    changed: model.changed.filter((other) => other !== index),
    queue: adding ? model.queue.filter((queued) => queued.index !== index) : model.queue,
  };
};

const setPart = <M extends Viewing>(model: M, part: typeof Part.Type): M => {
  const { index, lines, left } = part;
  const either = changesOf(model, index)?.either;
  const parts = model.parts.filter((other) => other.index !== index);

  const isAnyViewed = either
    ? countLines(removeLines(either, lines)) < countLines(either)
    : left < leftOf(model, index, noLines);

  return {
    ...withoutCleared(model, index),
    viewed: model.viewed.filter((other) => other !== index),
    parts: countLines(lines) > 0 && isAnyViewed ? [...parts, part] : parts,
  };
};

/** Turns a file, and finds the next one among the files that the reader can go on to. */
export const turnViewed = <M extends Viewing>(
  model: M,
  index: number,
  within: readonly number[] = model.listed,
): Turned<M> => {
  const adding = !model.viewed.includes(index);
  const isOwn = (part: typeof Part.Type) => part.index === index;
  const before = (adding ? model.parts : model.replaced).find(isOwn);
  const others = model.replaced.filter((part) => !isOwn(part));
  const replaced = before && adding ? [...others, before] : others;
  const whole = { ...setWhole(model, index, adding), replaced };
  const restored = adding ? undefined : before;
  const kept = restored ? [{ index, viewed: true, lines: restored.lines }] : [];

  const turned = restored
    ? setPart(whole, { ...restored, left: leftOf(model, index, restored.lines) })
    : whole;

  const reachable = { ...turned, listed: within };

  return {
    ...withUnsaved(turned, [{ index, viewed: adding }, ...kept]),
    next: adding ? nextUnviewed(reachable, index, isWaiting(model, index)) : undefined,
    below: adding ? nextOnScreen(reachable, index) : undefined,
  };
};

const leftAfter = (model: Viewing, { index, lines }: Picked, viewed: Lines) => {
  if (changesOf(model, index)) {
    return leftOf(model, index, viewed);
  }

  const known = viewedOf(model, index);
  const more = countLines(removeLines(lines, known.lines));
  const less = countLines(removeLines(lines, viewed));

  return known.left - more + less;
};

const turnPart = <M extends Viewing>(model: M, picked: Picked, adding: boolean) => {
  const { index, lines } = picked;
  const known = viewedOf(model, index).lines;
  const viewed = adding ? addLines(known, lines) : removeLines(known, lines);
  const left = leftAfter(model, picked, viewed);

  if (!adding) {
    return setPart(model, { index, lines: viewed, left });
  }

  const drawn = changesOf(model, index, picked.quiet === true)?.drawn;
  const isDone = drawn ? countLines(removeLines(drawn, viewed)) === 0 : left <= 0;

  // The last lines finish the file, together with what it changes besides lines.
  return !isDone ? setPart(model, { index, lines: viewed, left }) : setWhole(model, index, true);
};

/** Marks lines as viewed, or takes their marks away. The last lines of a file mark all of it. */
export const turnLines = <M extends Viewing>(
  model: M,
  picked: readonly Picked[],
  adding: boolean,
  within: readonly number[] = model.listed,
): Turned<M> => {
  const touched = new Set(picked.map(({ index }) => index));
  const replaced = model.replaced.filter(({ index }) => !touched.has(index));
  const start = { ...model, replaced };
  const turned = picked.reduce((result, part) => turnPart(result, part, adding), start);
  const last = picked.at(-1)?.index ?? -1;

  // Another window can have taken marks away, so only the host knows whether a file is finished.
  const marks = picked.map((part) => ({ ...part, viewed: adding }));

  const isDone = turned.viewed.includes(last);
  const reachable = { ...turned, listed: within };

  return {
    ...withUnsaved(turned, marks),
    next: isDone ? (nextUnviewed(reachable, last, isWaiting(model, last)) ?? last) : undefined,
    below: isDone ? (nextOnScreen(reachable, last) ?? last) : undefined,
  };
};

export const withoutSaved = (unsaved: Marks, saved: Marks): Marks =>
  unsaved.filter((mark) => !saved.some((other) => covers(other, mark)));

/** Keeps marks that could not be saved, as the reader has them now. */
export const withFailed = (model: Viewing, failed: Marks): Marks => {
  const again = failed.flatMap((mark) => restate(model, mark));

  return [...withoutSaved(model.unsavedMarks, again), ...again];
};

/** Whether the selected file is viewed, or nothing when it is not listed. */
export const isSelectedViewed = ({
  listed,
  viewed,
  selected,
}: Pick<Viewing, 'listed' | 'viewed'> & { readonly selected: number }): boolean | undefined =>
  listed.includes(selected) ? viewed.includes(selected) : undefined;

export const viewedCount = <M>(
  h: Html.H<M>,
  { viewed, cleared }: { readonly viewed: number; readonly cleared: number },
  total: number,
): Html.Element<M, never, Html.Events, HTMLDivElement, 'div'> | null => {
  if (total === 0) {
    return null;
  }

  const others = cleared > 0 ? ', ' + cleared + ' not read' : '';
  const some = viewed + ' of ' + total + ' viewed' + others;
  const text = viewed === total ? 'All ' + total + ' viewed' : some;
  const percent = 100;
  const widthOf = (files: number) => ({ width: (percent * files) / total + '%' });

  return h.div.class('viewedCount').children(
    text,
    // Cleared files leave nothing to do, so the bar is full once the others are viewed.
    h.div
      .class('viewedBar')
      .attr('aria-hidden', 'true')
      .children(
        h.div.style(widthOf(viewed)),
        h.div.attr('data-cleared', '').style(widthOf(cleared)),
      ),
  );
};
