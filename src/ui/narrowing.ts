import { Schema } from 'effect';

import { matchFiles } from '../core/narrow.ts';
import { Found } from '../core/review.ts';
import type { Cleared, Queued } from '../core/review.ts';
import type { Section } from '../kit/FileTree/model.ts';
import { plural } from '../kit/plural.ts';
import { countHidden, hiddenFiles } from './hiding.ts';
import type { HiddenBy, Hiding } from './hiding.ts';
import { describeMatches, isTextSearch } from './textSearch/textSearch.ts';
import { doneIn } from './viewed.ts';

/** What a filter and a search leave, and what the filter alone leaves out. */
export interface Left {
  /** Every file in the order of the tree, also those that the filter leaves out. */
  readonly order: readonly number[];
  /** The files in the tree. */
  readonly sections: readonly Section[];
  /** The files that the tree shows, in the same order. */
  readonly matching: readonly number[];
  /** The files that the reader can select, which a text search leaves alone. */
  readonly rows: readonly number[];
  /**
   * The files in the diff: the selected ones, or else all in the tree that are not done. A done file
   * that the reader went to is there alone.
   */
  readonly listed: readonly number[];
  /** The files in Review that the tree or the diff shows, in order. */
  readonly waiting: readonly number[];
  readonly hidden: readonly number[];
  readonly hiddenBy: typeof HiddenBy.Type;
  /** The picked file, while only that keeps it in the list. */
  readonly outside: number | undefined;
  /** The done file that the reader went to, which is then alone in the diff until they leave it. */
  readonly visiting: number | undefined;
}

export const Answer = Schema.Struct({
  ...Found.fields,
  query: Schema.String,
  /** The matches are of a diff that is no longer drawn, until the next answer. */
  outdated: Schema.optionalKey(Schema.Boolean),
});

/** Says that the matches are of files or lines that no longer show. */
export const outdate = (found: typeof Answer.Type | undefined): typeof Answer.Type | undefined =>
  found && { ...found, outdated: true };

export interface Narrowed extends Hiding {
  readonly review: Hiding['review'] & { readonly files: Parameters<typeof matchFiles>[0] };
  /** Every file as it is sorted by folder or kind. */
  readonly sorted: readonly number[];
  readonly query: string;
  readonly mode: 'name' | 'text';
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
  readonly found: typeof Answer.Type | undefined;
}

const nameIn = ({ mode, query }: Pick<Narrowed, 'mode' | 'query'>) =>
  mode === 'name' ? query : '';

export const isSearching = (model: Pick<Narrowed, 'mode' | 'query'>): boolean =>
  isTextSearch(model) || nameIn(model).trim() !== '';

/** The done file that the reader went to. A search and a selection show others beside it. */
const visited = (
  model: Pick<Narrowed, 'mode' | 'query' | 'pinned' | 'selection'>,
  isDone: (index: number) => boolean,
) => {
  const { pinned, selection } = model;
  const isAlone = selection.length === 0 && !isSearching(model);

  return isAlone && pinned !== undefined && isDone(pinned) ? pinned : undefined;
};

const describeDone = (read: number, unread: number) =>
  (read > 0 ? read + ' viewed, ' : '') + unread + ' not read';

/** Lists the files that match. Until the first answer to a text search, that is all it goes through. */
export const narrow = <M extends Narrowed>(
  model: M,
  change: Partial<Omit<Narrowed, 'review' | 'choices'>> = {},
): Omit<M, keyof Left> & M & Left => {
  const next = { ...model, ...change };
  const { review, sorted, kinds, only, viewed, queue, pinned, selection } = next;

  const seen = new Set(viewed);
  const done = doneIn(next);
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
  const found = isTextSearch(next) ? next.found : undefined;
  const holding = found && new Set(found.lines.map(({ file }) => file));

  const rows = matchFiles(review.files, kept, { name: nameIn(next), kinds: [] });
  const matching = holding ? kept.filter((index) => holding.has(index)) : rows;

  // Whoever searches wants every match, and not only those that are left to view.
  const searching = isSearching(next);
  const visiting = visited(next, isDone);

  const isShown = (index: number) =>
    visiting === undefined ? searching || !isDone(index) : index === visiting;

  const all = matching.filter(isShown);

  // A search by name helps to find more files to select, so it takes none away.
  const isAnswered = holding !== undefined && found?.outdated !== true;
  const selectable = isAnswered ? matching : kept;
  const isSelected = new Set(selection);
  const listed = selection.length > 0 ? selectable.filter((index) => isSelected.has(index)) : all;

  const inReview = new Set(queued);

  // A search by name leaves selected files in the diff, where they are still in Review.
  const present = new Set([...matching, ...listed]);
  const waiting = queued.filter((index) => present.has(index));

  const finished = matching.filter(isDone);
  const unread = finished.filter((index) => !seen.has(index)).length;
  const note = describeDone(finished.length - unread, unread);

  const sections = [
    {
      name: 'Review',
      files: matching.filter((index) => inReview.has(index)),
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
      files: finished,
      flat: true,
      folded: !searching,
      ...(unread > 0 ? { note } : {}),
    },
  ];

  return {
    ...next,
    order,
    found,
    sections,
    matching,
    rows,
    listed,
    waiting,
    hidden,
    hiddenBy,
    outside,
    visiting,
  };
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

/** Whether the reader asks for some files, and does not only hide others. */
export const isPicking = (model: Pick<Narrowed, 'mode' | 'query' | 'kinds' | 'only'>): boolean =>
  isSearching(model) || model.kinds.length > 0 || model.only.trim() !== '';

/** The files to clear: those in Files that nobody began or selected and that no filter leaves out. */
export const clearable = ({
  sections,
  parts,
  outside,
  selection,
  ...search
}: Pick<Left, 'sections' | 'outside'> &
  Pick<Narrowed, 'mode' | 'query' | 'found' | 'selection'> & {
    readonly parts: readonly { readonly index: number }[];
  }): readonly number[] => {
  const { query, outdated } = search.found ?? {};

  const isAnswered = query === search.query && outdated !== true;

  // Until there is an answer, the tree still shows files that do not match.
  if (isTextSearch(search) && !isAnswered) {
    return [];
  }

  const kept = new Set([...parts.map(({ index }) => index), ...selection, outside]);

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

export const describeSearch = (
  model: Narrowed & Left & { readonly at: number },
): { counted: string; status: string } => {
  const { found, listed, hidden, selection, at } = model;
  const total = model.review.files.length;
  const isPartial = isSearching(model) || hidden.length > 0;
  const isSelecting = selection.length > 0;
  const matching = isPartial ? countMatching(model) : undefined;
  const shown = isSelecting ? listed.length : matching;
  const counted = countFiles(total, shown);

  if (!found) {
    const isBoth = isSearching(model) && hidden.length > 0;
    const inList = countFiles(total, matching) + (isBoth ? ' · ' + hidden.length + ' hidden' : '');

    return {
      counted,
      status: isSelecting && !isSearching(model) ? describeSelection(model) : inList,
    };
  }

  const also = found.hidden > 0 ? ' · Also in ' + plural(found.hidden, 'hidden file') : '';

  const searched = isSelecting ? searchedIn(model).files.length : total;

  return { counted, status: describeMatches(found, at, searched) + also };
};
