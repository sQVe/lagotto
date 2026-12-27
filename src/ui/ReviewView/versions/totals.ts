import { commentedFile } from '../../../core/review.ts';
import { filterFiles } from '../../narrowing.ts';
import { sameFiles } from '../../reload/sameFiles.ts';
import type { Ready } from '../definition.ts';
import { pickInWhole } from './views.ts';

export interface Totals {
  readonly files: number;
  readonly additions: number;
  readonly deletions: number;
}

type Sized = readonly Omit<NonNullable<Ready['since']>['files'][number], 'isAll'>[];

/** Adds up what the filter leaves, as the headers of the files count it. */
const addUp = (
  model: Ready,
  files: Sized,
  { exposed, selection }: { exposed: readonly number[]; selection: readonly number[] | undefined },
): Totals => {
  const shown = filterFiles(model, files, selection);
  let additions = 0;
  let deletions = 0;

  for (const index of shown) {
    const file = files[index];
    const hides = model.choices.hideWhitespace && !exposed.includes(index);
    const counts = (hides ? file?.quiet : undefined) ?? file;

    additions += counts?.additions ?? 0;
    deletions += counts?.deletions ?? 0;
  }

  return { files: shown.length, additions, deletions };
};

const unlessEmpty = (selection: readonly number[]) =>
  selection.length > 0 ? selection : undefined;

/** How large both views are with the same filter, also the one that is not open. */
export const totalsOf = (model: Ready): { whole: Totals; since: Totals } => {
  const { review, whole, since, exposed, selection } = model;
  const edited = since?.files ?? [];
  const { allNow } = sameFiles(review.files, edited);
  const amongEdits = allNow(selection);
  const there = new Set(review.files.flatMap(({ path, status }) => (status === 'D' ? [] : [path])));

  // A comment keeps a selected file in the list, unless Git lists it as a new one too. Without any
  // left, the switch shows all edits.
  const kept = new Set(
    selection.filter((index) => {
      const file = review.files[index];

      return file?.status !== 'D' || !there.has(file.path);
    }),
  );

  const isKept = model.comments.some((comment) => kept.has(commentedFile(comment)));
  const isListed = whole !== undefined || isKept;
  const isPart = selection.length > 0 && isListed;
  const inSince = isPart ? amongEdits : unlessEmpty(amongEdits);
  const inWhole = whole ? { ...whole, ...pickInWhole(model, whole) } : model;

  return {
    whole: addUp(model, whole?.files ?? review.files, {
      exposed: inWhole.exposed,
      selection: unlessEmpty(inWhole.selection),
    }),
    since: addUp(model, edited, { exposed: allNow(exposed), selection: inSince }),
  };
};
