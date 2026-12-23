import type { Html } from 'effect/ui/html';

import type { Mark } from '../core/review.ts';

type Marks = readonly (typeof Mark.Type)[];

interface Viewing {
  readonly listed: readonly number[];
  readonly viewed: readonly number[];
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

/** Marks a file as viewed, or takes its mark away. Says what to save and which file comes next. */
export const turnViewed = <M extends Viewing>(
  model: M,
  index: number,
): { model: M; marks: Marks; next: number | undefined } => {
  const adding = !model.viewed.includes(index);
  const others = model.viewed.filter((other) => other !== index);
  const viewed = adding ? [...others, index] : others;
  const changed = model.changed.filter((other) => other !== index);
  const unsaved = model.unsavedMarks.filter((mark) => mark.index !== index);

  return {
    model: { ...model, viewed, changed, unsavedMarks: [] },
    marks: [...unsaved, { index, viewed: adding }],
    next: adding ? nextUnviewed({ listed: model.listed, viewed }, index) : undefined,
  };
};

/** The marks that still have to be saved after a save of some of them. */
export const withoutSaved = (unsaved: Marks, saved: Marks): Marks =>
  unsaved.filter(
    ({ index, viewed }) => !saved.some((mark) => mark.index === index && mark.viewed === viewed),
  );

/** Keeps marks that could not be saved. The reader can have changed them since. */
export const withFailed = ({ unsavedMarks, viewed }: Viewing, failed: Marks): Marks => [
  ...unsavedMarks.filter(({ index }) => !failed.some((mark) => mark.index === index)),
  ...failed.map(({ index }) => ({ index, viewed: viewed.includes(index) })),
];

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
