import { Schema } from 'effect';

import { matchFiles } from '../core/narrow.ts';
import { Found } from '../core/review.ts';
import type { Folds } from '../kit/FileTree.ts';
import { plural } from '../kit/plural.ts';
import { countHidden, hiddenFiles } from './hiding.ts';
import type { HiddenBy, Hiding } from './hiding.ts';
import { describeMatches, isTextSearch } from './textSearch.ts';

/** What a filter and a search leave, and what the filter alone leaves out. */
interface Left {
  readonly listed: readonly number[];
  readonly hidden: readonly number[];
  readonly hiddenBy: typeof HiddenBy.Type;
}

/** The matches, with the text they were found for. */
export const Answer = Schema.Struct({
  ...Found.fields,
  query: Schema.String,
  /** The matches are of a diff that is no longer drawn, until the next answer. */
  outdated: Schema.optionalKey(Schema.Boolean),
});

/** What decides which files are listed. */
export interface Narrowed extends Hiding {
  readonly review: Hiding['review'] & { readonly files: Parameters<typeof matchFiles>[0] };
  readonly order: readonly number[];
  readonly query: string;
  readonly mode: 'name' | 'text';
  readonly kinds: readonly string[];
  readonly only: string;
  readonly hideViewed: boolean;
  readonly viewed: readonly number[];
  readonly pinned: number | undefined;
  readonly found: typeof Answer.Type | undefined;
}

const nameIn = ({ mode, query }: Pick<Narrowed, 'mode' | 'query'>) =>
  mode === 'name' ? query : '';

/** Lists the files that match. Until the first answer to a text search, that is all it goes through. */
export const narrow = <M extends Narrowed>(
  model: M,
  change: Partial<Omit<Narrowed, 'review' | 'choices'>> = {},
): Omit<M, 'listed' | 'hidden' | 'hiddenBy'> & M & Left => {
  const next = { ...model, ...change };
  const { review, order, kinds, only, hideViewed, viewed, pinned } = next;

  const places = hiddenFiles(next);
  const without = [...places.keys(), ...(hideViewed ? viewed : [])];

  const kept = matchFiles(review.files, order, {
    name: '',
    kinds,
    only,
    without,
    pinned,
  });

  const isKept = new Set(kept);
  const hidden = order.filter((index) => !isKept.has(index));
  const hiddenBy = countHidden(places, hidden);
  const found = isTextSearch(next) ? next.found : undefined;
  const holding = found && new Set(found.lines.map(({ file }) => file));

  const listed = holding
    ? kept.filter((index) => holding.has(index))
    : matchFiles(review.files, kept, { name: nameIn(next), kinds: [] });

  return { ...next, found, listed, hidden, hiddenBy };
};

/** Whether what is saved to hide in this repository has files to hide in this review. */
export const hidesSome = ({ review, order, choices }: Narrowed): boolean => {
  const { hide } = choices;

  return matchFiles(review.files, order, { name: '', kinds: [], hide }).length < order.length;
};

/** The files that a text search goes through. Among the others it only looks. */
export const searchedIn = ({
  order,
  hidden,
}: Pick<Narrowed & Left, 'order' | 'hidden'>): {
  files: readonly number[];
  hidden: readonly number[];
} => {
  const left = new Set(hidden);

  return { files: order.filter((index) => !left.has(index)), hidden };
};

/** Whether a search leaves out files. */
export const isSearching = (model: Pick<Narrowed, 'mode' | 'query'>): boolean =>
  isTextSearch(model) || nameIn(model).trim() !== '';

/** Whether the reader asks for some files, and does not only hide others. */
export const isPicking = (model: Pick<Narrowed, 'mode' | 'query' | 'kinds' | 'only'>): boolean =>
  isSearching(model) || model.kinds.length > 0 || model.only.trim() !== '';

const countFiles = (total: number, matching: number | undefined) =>
  (matching === undefined ? '' : matching + ' of ') + plural(total, 'file');

/** Counts what the search left, and says what the button for folders can do. */
export const describeSearch = (
  model: Narrowed & Left & { readonly at: number; readonly folders: typeof Folds.Type },
): { counted: string; status: string; folds: typeof Folds.Type } => {
  const { found, listed, hidden, at } = model;
  const total = model.review.files.length;
  const isPartial = isSearching(model) || hidden.length > 0;
  const matching = isPartial ? listed.length : undefined;
  const counted = countFiles(total, matching);

  if (!found) {
    return { counted, status: counted, folds: model.folders };
  }

  const also = found.hidden > 0 ? ' · Also in ' + plural(found.hidden, 'hidden file') : '';
  // The matches cover the tree, which keeps its folders for later.
  const folds = { open: false, closed: false };

  return { counted, status: describeMatches(found, at, total) + also, folds };
};
