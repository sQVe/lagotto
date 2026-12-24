import { Schema } from 'effect';

import { matchFiles } from '../core/narrow.ts';
import { Found } from '../core/review.ts';
import { plural } from '../kit/plural.ts';
import { countHidden, hiddenFiles } from './hiding.ts';
import type { HiddenBy, Hiding } from './hiding.ts';
import { describeMatches, isTextSearch } from './textSearch/textSearch.ts';

/** What a filter and a search leave, and what the filter alone leaves out. */
export interface Left {
  /** The files in the list, from which the reader selects. */
  readonly rows: readonly number[];
  /** The files in the review area: the selected ones, or else all that are left. */
  readonly listed: readonly number[];
  readonly hidden: readonly number[];
  readonly hiddenBy: typeof HiddenBy.Type;
  /** The picked file, while only that keeps it in the list. */
  readonly outside: number | undefined;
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
  readonly order: readonly number[];
  readonly query: string;
  readonly mode: 'name' | 'text';
  readonly kinds: readonly string[];
  readonly only: string;
  readonly hideViewed: boolean;
  readonly viewed: readonly number[];
  /** The files that the reader selected to see alone. Without any, the review shows all. */
  readonly selection: readonly number[];
  readonly pinned: number | undefined;
  readonly found: typeof Answer.Type | undefined;
}

const nameIn = ({ mode, query }: Pick<Narrowed, 'mode' | 'query'>) =>
  mode === 'name' ? query : '';

/** Lists the files that match. Until the first answer to a text search, that is all it goes through. */
export const narrow = <M extends Narrowed>(
  model: M,
  change: Partial<Omit<Narrowed, 'review' | 'choices'>> = {},
): Omit<M, keyof Left> & M & Left => {
  const next = { ...model, ...change };
  const { review, order, kinds, only, hideViewed, viewed, pinned, selection } = next;

  const places = hiddenFiles(next);
  const without = [...places.keys(), ...(hideViewed ? viewed : [])];

  const filter = { name: '', kinds, only, without };
  const kept = matchFiles(review.files, order, { ...filter, pinned });

  const isOutside = pinned !== undefined && matchFiles(review.files, [pinned], filter).length === 0;

  const outside = isOutside ? pinned : undefined;

  const isKept = new Set(kept);
  const hidden = order.filter((index) => !isKept.has(index));
  const hiddenBy = countHidden(places, hidden);
  const found = isTextSearch(next) ? next.found : undefined;
  const holding = found && new Set(found.lines.map(({ file }) => file));

  const rows = matchFiles(review.files, kept, { name: nameIn(next), kinds: [] });
  const all = holding ? kept.filter((index) => holding.has(index)) : rows;

  // A search by name helps to find more files to select, so it takes none away.
  const isAnswered = holding !== undefined && found?.outdated !== true;
  const selectable = isAnswered ? all : kept;
  const isSelected = new Set(selection);
  const listed = selection.length > 0 ? selectable.filter((index) => isSelected.has(index)) : all;

  return { ...next, found, rows, listed, hidden, hiddenBy, outside };
};

/** Whether what is saved to hide in this repository has files to hide in this review. */
export const hidesSome = ({ review, order, choices }: Narrowed): boolean => {
  const { hide } = choices;

  return matchFiles(review.files, order, { name: '', kinds: [], hide }).length < order.length;
};

/** The files that a text search goes through, and those it only counts. */
export const searchedIn = ({
  order,
  hidden,
  selection,
}: Pick<Narrowed & Left, 'order' | 'hidden' | 'selection'>): {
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

export const isSearching = (model: Pick<Narrowed, 'mode' | 'query'>): boolean =>
  isTextSearch(model) || nameIn(model).trim() !== '';

/** Whether the reader asks for some files, and does not only hide others. */
export const isPicking = (model: Pick<Narrowed, 'mode' | 'query' | 'kinds' | 'only'>): boolean =>
  isSearching(model) || model.kinds.length > 0 || model.only.trim() !== '';

const countFiles = (total: number, matching: number | undefined) =>
  (matching === undefined ? '' : matching + ' of ') + plural(total, 'file');

/** Counts the selected files that a filter hides too, because they come back with it. */
const describeSelection = ({ review, selection }: Pick<Narrowed, 'review' | 'selection'>): string =>
  selection.length + ' of ' + review.files.length + ' selected';

export const describeSearch = (
  model: Narrowed & Left & { readonly at: number },
): { counted: string; status: string } => {
  const { found, rows, listed, hidden, selection, at } = model;
  const total = model.review.files.length;
  const isPartial = isSearching(model) || hidden.length > 0;
  const isNarrowed = isPartial || selection.length > 0;
  const shown = isNarrowed ? listed.length : undefined;
  const counted = countFiles(total, shown);

  if (!found) {
    const matching = isPartial ? rows.length : undefined;
    const inList = countFiles(total, matching);
    const isSelecting = selection.length > 0 && !isSearching(model);

    return { counted, status: isSelecting ? describeSelection(model) : inList };
  }

  const also = found.hidden > 0 ? ' · Also in ' + plural(found.hidden, 'hidden file') : '';

  const isSelecting = selection.length > 0;
  const searched = isSelecting ? searchedIn(model).files.length : total;

  return { counted, status: describeMatches(found, at, searched) + also };
};
