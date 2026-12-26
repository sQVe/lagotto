import { leaveFinished, narrow, outdate, pinsDone } from './narrowing.ts';
import type { Answer, Left, Narrowed } from './narrowing.ts';

interface Selecting extends Narrowed, Left {
  /** The files that Shift selects from: the last ones clicked, or added with the keyboard. */
  readonly anchor: readonly number[];
  /** The current file. */
  readonly selected: number;
  readonly found: typeof Answer.Type | undefined;
  readonly finishing: Left['finishing'];
  readonly choices: Narrowed['choices'] & { readonly oneFile: boolean };
}

type OnScreen = Pick<Selecting, 'selection' | 'selected' | 'listed'> & {
  readonly choices: { readonly oneFile: boolean };
};

/** Shows only some files, or all of them again. The list keeps its rows, so it stays in place. */
export const select = <M extends Selecting>(given: M, selection: readonly number[]): M => {
  const model = leaveFinished(given);

  return {
    ...narrow(model, {
      selection,
      // Nobody comes back to a done file when the selection ends.
      ...(selection.length > 0 && pinsDone(model) ? { pinned: undefined } : {}),
    }),
    found: outdate(model.found),
    sections: model.sections,
    matching: model.matching,
    rows: model.rows,
  };
};

/**
 * Adds files to the selection, or takes them away when all are in it. The first ones join the
 * current file, as in a file manager.
 */
export const turnFiles = <M extends Selecting>(model: M, files: readonly number[]): M => {
  const { selection, hidden, listed, selected } = model;

  if (selection.length === 0) {
    const current = listed.includes(selected) ? [selected] : [];

    return select({ ...model, anchor: files }, Array.from(new Set([...current, ...files])));
  }

  const isSelected = new Set(selection);
  const added = files.filter((index) => !isSelected.has(index));
  const turned = new Set(files);
  const left = selection.filter((index) => !turned.has(index));
  const isHidden = new Set(hidden);
  // Files that nobody sees must not keep the review empty.
  const kept = left.some((index) => !isHidden.has(index)) ? left : [];
  const next = added.length > 0 ? [...selection, ...added] : kept;

  return select({ ...model, anchor: files }, next);
};

/** Selects from the anchor to some files. The keyboard says where it starts instead. */
export const extendTo = <M extends Selecting>(
  model: M,
  { files, from, adding }: { files: readonly number[]; from?: readonly number[]; adding: boolean },
): M => {
  const { rows, selection } = model;
  const places = new Map(rows.map((index, place) => [index, place]));
  const known = (from ?? model.anchor).filter((index) => places.has(index));
  const anchor = known.length > 0 ? known : [model.selected];

  const reached = [...anchor, ...files].flatMap((index) => places.get(index) ?? []);
  const first = reached.reduce((least, place) => Math.min(least, place), Infinity);
  const last = reached.reduce((most, place) => Math.max(most, place), -1);
  const range = rows.slice(first, last + 1);
  const kept = adding ? selection : [];

  return select({ ...model, anchor }, Array.from(new Set([...kept, ...range])));
};

/** The only file selected, from which the reader goes through the review one file at a time. */
export const fileAlone = ({ selection }: Pick<Selecting, 'selection'>): number | undefined =>
  selection.length === 1 ? selection[0] : undefined;

/** Whether the review shows only the current file, because the reader selected no others. */
export const showsCurrent = ({
  selection,
  choices,
}: Pick<OnScreen, 'selection' | 'choices'>): boolean => choices.oneFile && selection.length === 0;

/** The files in the review area. The reader can go on to the others in the list. */
export const shownFiles = (model: OnScreen): readonly number[] => {
  const { listed, selected } = model;

  if (!showsCurrent(model)) {
    return listed;
  }

  return listed.includes(selected) ? [selected] : [];
};

/** The only file in the review area, whether the reader selected it or sees each file alone. */
export const onlyShown = (model: OnScreen): number | undefined =>
  showsCurrent(model) ? shownFiles(model)[0] : fileAlone(model);

/**
 * The files that the reader can go through. One file alone gives way to any other in the list. It
 * keeps its place among them when the list leaves it out, so that the reader goes on from there.
 */
export const reachable = (model: Selecting): readonly number[] => {
  const alone = fileAlone(model);

  if (alone === undefined) {
    return model.listed;
  }

  const everything = { ...model, selection: [] };
  const isReachable = new Set([...narrow(everything).listed, alone]);

  return model.order.filter((index) => isReachable.has(index));
};

/** Shows the file that the reader goes on to, in place of the one that was alone. */
export const giveWay = <M extends Selecting>(model: M, next: number): M => {
  const alone = fileAlone(model);

  return alone === undefined || alone === next
    ? model
    : select({ ...model, anchor: [next] }, [next]);
};
