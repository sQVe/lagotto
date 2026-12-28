import { FadeSwitcher, FocusDiff } from '../../browser.ts';
import type { Ready } from '../../definition.ts';
import { loadFolder } from '../../versions/loading.ts';

/** Closes the list and opens the review of a worktree. */
export const goTo = (
  model: Ready,
  folder: string,
): {
  readonly model: Ready;
  readonly run: readonly (
    | ReturnType<typeof FadeSwitcher.make>
    | ReturnType<typeof FocusDiff.make>
    | ReturnType<typeof loadFolder>['run'][number]
  )[];
} => {
  const closed = { ...model, switcher: { ...model.switcher, open: false } };
  const { model: next, run } = loadFolder(closed, folder);
  // Leaves a comment before it goes away with its review. That would hold back the next keys.
  const leave = next === closed ? [] : [FocusDiff.make({})];

  return { model: next, run: [FadeSwitcher.make({}), ...leave, ...run] };
};
