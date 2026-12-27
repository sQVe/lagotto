import { Schema } from 'effect';

import { hiddenFiles } from '../core/hiddenFiles.ts';
import type { Hiding } from '../core/hiddenFiles.ts';
import { matchFiles } from '../core/narrow.ts';
import { Found } from '../core/review.ts';
import type { Cleared, Queued } from '../core/review.ts';
import type { Section } from '../kit/FileTree/model.ts';
import { plural } from '../kit/plural.ts';
import { countHidden } from './hiding.ts';
import type { HiddenBy } from './hiding.ts';
import { doneIn } from './viewed.ts';

/** What a filter and a search leave, and what the filter alone leaves out. */
export interface Left {
  /** Every file in the order of the tree, also those that the filter leaves out. */
  readonly order: readonly number[];
  /** The files in the tree. */
  readonly sections: readonly Section[];
  /** The files that the tree shows, in the same order. */
  readonly matching: readonly number[];
  /** The files that the reader can select. */
  readonly rows: readonly number[];
  /**
   * The files in the diff: the selected ones, or else all in the tree that are not done. A done file
   * that the reader went to is there alone.
   */
  readonly listed: readonly number[];
  /** The files in the queue that the tree or the diff shows, in order. */
  readonly waiting: readonly number[];
  readonly hidden: readonly number[];
  readonly hiddenBy: typeof HiddenBy.Type;
  /** The picked file, while only that keeps it in the list. */
  readonly outside: number | undefined;
  /** The done file that the reader went to, which is then alone in the diff until they leave it. */
  readonly visiting: number | undefined;
  /** Files that the reader just finished, until all files are listed again. */
  readonly finishing: typeof Finishing.Type | undefined;
}

export interface Narrowed extends Hiding {
  readonly review: Hiding['review'] & { readonly files: Parameters<typeof matchFiles>[0] };
  /** Every file as it is sorted by folder or kind. */
  readonly sorted: readonly number[];
  readonly query: string;
  readonly kinds: readonly string[];
  readonly only: string;
  readonly viewed: readonly number[];
  /** The files that the reader selected to see alone. Without any, the review shows all. */
  readonly selection: readonly number[];
  /** The files to review, in order. */
  readonly queue: readonly (typeof Queued.Type)[];
  /** The files that were cleared without reading them. */
  readonly cleared: readonly (typeof Cleared.Type)[];
  readonly pinned: number | undefined;
  /** Files that are done, but still listed as they were before that. */
  readonly finishing?: typeof Finishing.Type | undefined;
}

/**
 * Files that were just finished with Space. They stay open and in their place, so that the reader
 * sees the last change turn quiet, until the review goes on. Scrolling and clicking elsewhere leave
 * them there, because the page would move under the pointer.
 */
export const Finishing = Schema.Struct({
  files: Schema.Array(Schema.Int),
  /** Where the review goes on, unless the last file of a selection was not finished. */
  next: Schema.UndefinedOr(Schema.Int),
});

export const Answer = Schema.Struct({
  ...Found.fields,
  query: Schema.String,
  /** The matches are of a diff that is no longer drawn, until the next answer. */
  outdated: Schema.optionalKey(Schema.Boolean),
});

/** Says that the matches are of files or lines that no longer show. */
export const outdate = (found: typeof Answer.Type | undefined): typeof Answer.Type | undefined =>
  found && { ...found, outdated: true };

export const isSearching = ({ query }: Pick<Narrowed, 'query'>): boolean => query.trim() !== '';

/** The done file that the reader went to. A search and a selection show others beside it. */
const visited = (
  model: Pick<Narrowed, 'query' | 'pinned' | 'selection'>,
  isDone: (index: number) => boolean,
) => {
  const { pinned, selection } = model;
  const isAlone = selection.length === 0 && !isSearching(model);

  return isAlone && pinned !== undefined && isDone(pinned) ? pinned : undefined;
};

/** Whether the pinned file is a done one, also while a search or a selection shows others. */
export const pinsDone = (model: Narrowed): boolean =>
  model.pinned !== undefined && doneIn(model).has(model.pinned);

const describeDone = (read: number, unread: number) =>
  (read > 0 ? read + ' viewed, ' : '') + unread + ' not read';

/** The files that the reader just finished and that are still in their place. */
export const finishedIn = ({ finishing }: Pick<Left, 'finishing'>): readonly number[] =>
  finishing?.files ?? [];

/** Lists the files that match. */
export const narrow = <M extends Narrowed>(
  model: M,
  change: Partial<Omit<Narrowed, 'review' | 'choices'>> = {},
): Omit<M, keyof Left> & M & Left => {
  const next = { ...model, ...change };
  const { review, sorted, kinds, only, viewed, queue, selection, finishing } = next;
  const seen = new Set(viewed);
  const done = doneIn(next);
  const finished = finishedIn({ finishing }).filter((index) => done.has(index));
  // Nobody went to it as a done file, so it must not stay alone in the diff.
  const pinned = finished.some((index) => index === next.pinned) ? undefined : next.pinned;

  const isDone = (index: number) => done.has(index);
  const queued = queue.map(({ index }) => index).filter((index) => !isDone(index));
  const taken = new Set([...done, ...queued]);

  const order = [
    ...queued,
    ...sorted.filter((index) => !taken.has(index)),
    ...sorted.filter((index) => seen.has(index)),
    ...sorted.filter((index) => isDone(index) && !seen.has(index)),
  ];

  const places = hiddenFiles(next);
  const filter = { name: '', kinds, only, without: Array.from(places.keys()) };
  const kept = matchFiles(review.files, order, { ...filter, pinned });

  const isOutside = pinned !== undefined && matchFiles(review.files, [pinned], filter).length === 0;

  const outside = isOutside ? pinned : undefined;

  const isKept = new Set(kept);
  const hidden = order.filter((index) => !isKept.has(index));
  const hiddenBy = countHidden(places, hidden);
  const matching = matchFiles(review.files, kept, { name: next.query, kinds: [] });

  // Whoever searches wants every match, and not only those that are left to view.
  const searching = isSearching(next);
  const visiting = visited({ ...next, pinned }, isDone);

  const isShown = (index: number) =>
    visiting === undefined ? searching || !isDone(index) : index === visiting;

  const all = matching.filter(isShown);

  // A search by name helps to find more files to select, so it takes none away.
  const isSelected = new Set(selection);
  const listed = selection.length > 0 ? kept.filter((index) => isSelected.has(index)) : all;

  const inQueue = new Set(queued);

  // A search by name leaves selected files in the diff, where they are still in the queue.
  const present = new Set([...matching, ...listed]);
  const waiting = queued.filter((index) => present.has(index));

  const listedDone = matching.filter(isDone);
  const unread = listedDone.filter((index) => !seen.has(index)).length;
  const note = describeDone(listedDone.length - unread, unread);

  const sections = [
    {
      name: 'Queue',
      files: matching.filter((index) => inQueue.has(index)),
      flat: true,
      folded: false,
    },
    {
      name: 'Files',
      files: matching.filter((index) => !taken.has(index)),
      flat: false,
      folded: false,
    },
    {
      name: 'Done',
      files: listedDone,
      flat: true,
      folded: !searching,
      ...(unread > 0 ? { note } : {}),
    },
  ];

  return {
    ...next,
    pinned,
    order,
    sections,
    matching,
    rows: matching,
    listed,
    waiting,
    hidden,
    hiddenBy,
    outside,
    visiting,
    finishing: undefined,
  };
};

/** Lets the files go that the reader just finished, once they are somewhere else. */
export const leaveFinished = <M extends Narrowed & Pick<Left, 'finishing'>>(
  model: M,
  index?: number,
): M => {
  const { finishing } = model;
  const isStaying = index !== undefined && finishing?.files.includes(index) === true;

  return !finishing || isStaying ? model : narrow(model);
};

/** The files of any view that the reader wants to see, also those that are done. */
export const filterFiles = (
  { review, choices, passed, kinds, only, query }: Omit<Narrowed, 'selection'>,
  files: Narrowed['review']['files'],
  /** The files that show alone, if the reader selected some. */
  selection?: readonly number[],
): readonly number[] => {
  const places = hiddenFiles({ review: { ...review, files }, choices, passed });
  const without = Array.from(places.keys());
  const name = selection ? '' : query;

  return matchFiles(files, selection ?? Array.from(files.keys()), { name, kinds, only, without });
};

/** Whether what is saved to hide in this repository has files to hide in this review. */
export const hidesSome = ({ review, sorted, choices }: Narrowed): boolean => {
  const { hide } = choices;

  return matchFiles(review.files, sorted, { name: '', kinds: [], hide }).length < sorted.length;
};

/** The files that a text search goes through, and those it only counts. */
export const searchedIn = ({
  order,
  hidden,
  selection,
}: Pick<Left, 'order' | 'hidden'> & Pick<Narrowed, 'selection'>): {
  files: readonly number[];
  hidden: readonly number[];
} => {
  const left = new Set(hidden);
  const files = order.filter((index) => !left.has(index));

  if (selection.length === 0) {
    return { files, hidden };
  }

  const isSelected = new Set(selection);

  return { files: files.filter((index) => isSelected.has(index)), hidden: [] };
};

/** The kinds to filter by. Without a picked one that has no files, the reader could not let it go. */
export const pickableKinds = ({
  groups,
  kinds,
}: Pick<Narrowed, 'kinds'> & {
  readonly groups: readonly { readonly name: string; readonly count: number }[];
}): { name: string; count: number; picked: boolean }[] => {
  const present = new Set(groups.map(({ name }) => name));
  const absent = kinds.filter((name) => !present.has(name));

  return [
    ...groups.map(({ name, count }) => ({ name, count, picked: kinds.includes(name) })),
    ...absent.map((name) => ({ name, count: 0, picked: true })),
  ];
};

/** Whether the reader asks for some files, and does not only hide others. */
export const isPicking = (model: Pick<Narrowed, 'query' | 'kinds' | 'only'>): boolean =>
  isSearching(model) || model.kinds.length > 0 || model.only.trim() !== '';

/** The files to clear: those in Files that nobody began or selected and that no filter leaves out. */
export const clearable = ({
  sections,
  parts,
  outside,
  selection,
  finishing,
}: Pick<Left, 'sections' | 'outside' | 'finishing'> &
  Pick<Narrowed, 'selection'> & {
    readonly parts: readonly { readonly index: number }[];
  }): readonly number[] => {
  const begun = parts.map(({ index }) => index);
  const kept = new Set([...begun, ...finishedIn({ finishing }), ...selection, outside]);

  return (sections[1]?.files ?? []).filter((index) => !kept.has(index));
};

/** How many files the tree shows. */
export const countMatching = ({ sections }: Pick<Left, 'sections'>): number =>
  sections.reduce((count, { files }) => count + files.length, 0);

const countFiles = (total: number, matching: number | undefined) =>
  (matching === undefined ? '' : matching + ' of ') + plural(total, 'file');

/** Counts the selected files that a filter hides too, because they come back with it. */
const describeSelection = ({ review, selection }: Pick<Narrowed, 'review' | 'selection'>): string =>
  selection.length + ' of ' + review.files.length + ' selected';

export const describeSearch = (model: Narrowed & Left): { counted: string; status: string } => {
  const { listed, hidden, selection } = model;
  const total = model.review.files.length;
  const isPartial = isSearching(model) || hidden.length > 0;
  const isSelecting = selection.length > 0;
  const matching = isPartial ? countMatching(model) : undefined;
  const shown = isSelecting ? listed.length : matching;
  const left = isSearching(model) && hidden.length > 0 ? ' · ' + hidden.length + ' hidden' : '';
  const inList = countFiles(total, matching) + left;

  return {
    counted: countFiles(total, shown),
    status: isSelecting && !isSearching(model) ? describeSelection(model) : inList,
  };
};
