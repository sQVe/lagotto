import type { Html } from 'effect/ui/html';

import type { Mark, Part } from '../core/review.ts';
import { addLines, countLines, everyLine, noLines, removeLines } from '../lineRanges.ts';
import type { Lines } from '../lineRanges.ts';

type Marks = readonly (typeof Mark.Type)[];

/** Changed lines of one file. */
interface Picked {
  readonly index: number;
  readonly lines: Lines;
}

interface Viewing {
  readonly review: {
    readonly files: readonly { readonly additions: number; readonly deletions: number }[];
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

const totalOf = ({ review }: Pick<Viewing, 'review'>, index: number) => {
  const file = review.files[index];

  return (file?.additions ?? 0) + (file?.deletions ?? 0);
};

/** What is viewed of a file, and how many changed lines are not. */
const viewedOf = ({ review, viewed, parts }: Viewing, index: number) => {
  if (viewed.includes(index)) {
    return { lines: everyLine, left: 0 };
  }

  return (
    parts.find((part) => part.index === index) ?? {
      lines: noLines,
      left: totalOf({ review }, index),
    }
  );
};

const isWhole = ({ lines }: typeof Mark.Type) => lines === undefined;

/** Whether a mark that is saved says all that another one says. */
const covers = (saved: typeof Mark.Type, mark: typeof Mark.Type) => {
  const isAlike = saved.index === mark.index && saved.viewed === mark.viewed;
  const missing = removeLines(mark.lines ?? everyLine, saved.lines ?? everyLine);

  return isAlike && countLines(missing) === 0;
};

/** Says again what a mark was about. The reader can have changed it since. */
const restate = (model: Viewing, mark: typeof Mark.Type): Marks => {
  const { index } = mark;
  const lines = mark.lines ?? everyLine;
  const missing = removeLines(lines, viewedOf(model, index).lines);
  const kept = removeLines(lines, missing);

  if (isWhole(mark) && [missing, kept].some((some) => countLines(some) === 0)) {
    return [{ index, viewed: countLines(missing) === 0 }];
  }

  return [
    { index, viewed: false, lines: missing },
    { index, viewed: true, lines: kept },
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
  const total = totalOf(model, index);
  const parts = model.parts.filter((other) => other.index !== index);

  return {
    ...model,
    viewed: model.viewed.filter((other) => other !== index),
    parts: countLines(lines) > 0 && left < total ? [...parts, part] : parts,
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

const turnPart = <M extends Viewing>(model: M, { index, lines }: Picked, adding: boolean) => {
  const known = viewedOf(model, index);
  const missing = removeLines(lines, known.lines);

  if (!adding) {
    const left = known.left + countLines(removeLines(lines, missing));

    return setPart(model, { index, lines: removeLines(known.lines, lines), left });
  }

  const left = known.left - countLines(missing);

  // The last lines finish the file, together with what it changes besides lines.
  return left > 0
    ? setPart(model, { index, lines: addLines(known.lines, lines), left })
    : setWhole(model, index, true);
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
  const marks = picked.map(({ index, lines }) => ({ index, viewed: adding, lines }));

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
