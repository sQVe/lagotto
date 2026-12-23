import { Schema } from 'effect';

import { matchFiles } from '../core/narrow.ts';
import { Found } from '../core/review.ts';
import { plural } from '../kit/plural.ts';
import { countHidden, hiddenFiles } from './hiding.ts';
import type { HiddenBy, Hiding } from './hiding.ts';
import { describeMatches, isTextSearch } from './textSearch/textSearch.ts';

/** What a filter and a search leave, and what the filter alone leaves out. */
interface Left {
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
): Omit<M, keyof Left> & M & Left => {
  const next = { ...model, ...change };
  const { review, order, kinds, only, hideViewed, viewed, pinned } = next;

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

  const listed = holding
    ? kept.filter((index) => holding.has(index))
    : matchFiles(review.files, kept, { name: nameIn(next), kinds: [] });

  return { ...next, found, listed, hidden, hiddenBy, outside };
};

/** Whether what is saved to hide in this repository has files to hide in this review. */
export const hidesSome = ({ review, order, choices }: Narrowed): boolean => {
  const { hide } = choices;

  return matchFiles(review.files, order, { name: '', kinds: [], hide }).length < order.length;
};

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

export const isSearching = (model: Pick<Narrowed, 'mode' | 'query'>): boolean =>
  isTextSearch(model) || nameIn(model).trim() !== '';

/** Whether the reader asks for some files, and does not only hide others. */
export const isPicking = (model: Pick<Narrowed, 'mode' | 'query' | 'kinds' | 'only'>): boolean =>
  isSearching(model) || model.kinds.length > 0 || model.only.trim() !== '';

const countFiles = (total: number, matching: number | undefined) =>
  (matching === undefined ? '' : matching + ' of ') + plural(total, 'file');

export const describeSearch = (
  model: Narrowed & Left & { readonly at: number },
): { counted: string; status: string } => {
  const { found, listed, hidden, at } = model;
  const total = model.review.files.length;
  const isPartial = isSearching(model) || hidden.length > 0;
  const matching = isPartial ? listed.length : undefined;
  const counted = countFiles(total, matching);

  if (!found) {
    return { counted, status: counted };
  }

  const also = found.hidden > 0 ? ' · Also in ' + plural(found.hidden, 'hidden file') : '';

  return { counted, status: describeMatches(found, at, total) + also };
};
