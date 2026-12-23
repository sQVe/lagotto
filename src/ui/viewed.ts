import type { Html } from 'effect/ui/html';

import type { Mark, Part } from '../core/review.ts';
import { addLines, countLines, everyLine, noLines, removeLines } from '../lineRanges.ts';
import type { Lines } from '../lineRanges.ts';
import { isQuiet } from './whitespace.ts';
import type { Hiding } from './whitespace.ts';

type Marks = readonly (typeof Mark.Type)[];

/** Changed lines of one file. */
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
  readonly changed: readonly number[];
  readonly unsavedMarks: Marks;
}

/** The next file to read, in the order listed and from the start again after the last. */
const nextUnviewed = ({ listed, viewed }: Pick<Viewing, 'listed' | 'viewed'>, index: number) => {
  const done = new Set(viewed);
  const place = listed.indexOf(index);
  const after = listed.slice(place + 1);
  const before = listed.slice(0, Math.max(0, place));

  return [...after, ...before].find((other) => !done.has(other));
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

/** What is viewed of a file, and how many changed lines are not. */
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
const withUnsaved = <M extends Viewing>(model: M, marks: Marks) => {
  const replaced = marks.filter(isWhole).map(({ index }) => index);
  const whole = new Set(replaced);
  const unsaved = model.unsavedMarks.filter(({ index }) => !whole.has(index));

  return {
    model: { ...model, unsavedMarks: [] },
    marks: [...unsaved.flatMap((mark) => restate(model, mark)), ...marks],
  };
};

const setWhole = <M extends Viewing>(model: M, index: number, adding: boolean): M => {
  const others = model.viewed.filter((other) => other !== index);

  return {
    ...model,
    viewed: adding ? [...others, index] : others,
    parts: model.parts.filter((part) => part.index !== index),
    changed: model.changed.filter((other) => other !== index),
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
    ...model,
    viewed: model.viewed.filter((other) => other !== index),
    parts: countLines(lines) > 0 && isAnyViewed ? [...parts, part] : parts,
  };
};

/** Marks a file as viewed, or takes its mark away. Says what to save and which file comes next. */
export const turnViewed = <M extends Viewing>(
  model: M,
  index: number,
): { model: M; marks: Marks; next: number | undefined } => {
  const adding = !model.viewed.includes(index);
  const turned = setWhole(model, index, adding);

  return {
    ...withUnsaved(turned, [{ index, viewed: adding }]),
    next: adding ? nextUnviewed(turned, index) : undefined,
  };
};

/** How many changed lines on screen are left after marking some, or after taking marks away. */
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
): { model: M; marks: Marks; next: number | undefined } => {
  const turned = picked.reduce((result, part) => turnPart(result, part, adding), model);
  const last = picked.at(-1)?.index ?? -1;

  // Another window can have taken marks away, so only the host knows whether a file is finished.
  const marks = picked.map((part) => ({ ...part, viewed: adding }));

  return {
    ...withUnsaved(turned, marks),
    next: turned.viewed.includes(last) ? (nextUnviewed(turned, last) ?? last) : undefined,
  };
};

/** The marks that still have to be saved after a save of some of them. */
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

/** How much of the review is viewed, in words and as a bar. */
export const viewedCount = <M>(
  h: Html.H<M>,
  viewed: number,
  total: number,
): Html.Element<M, never, Html.Events, HTMLDivElement, 'div'> | null => {
  if (total === 0) {
    return null;
  }

  const text = viewed === total ? 'All ' + total + ' viewed' : viewed + ' of ' + total + ' viewed';
  const percent = 100;
  const width = (percent * viewed) / total + '%';

  return h.div
    .class('viewedCount')
    .children(
      text,
      h.div.class('viewedBar').attr('aria-hidden', 'true').children(h.div.style({ width })),
    );
};
