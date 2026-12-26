import { Stream } from 'effect';
import { Subscription } from 'effect/ui';

import { findFiles } from '../../core/findFiles.ts';
import type { Bases } from '../../core/review.ts';
import { icons } from '../../kit/icons/icons.ts';
import type { PaletteGroup } from '../../kit/overlays/commandPalette.ts';
import { plural } from '../../kit/plural.ts';

interface PickedFrom {
  readonly bases: typeof Bases.Type | undefined;
  /** The branch that the review compares with. */
  readonly base: string;
}

/**
 * The branches to compare with. Of the default branch and the one that this branch is built on, the
 * one that is not chosen comes first, so that Enter goes from one to the other.
 */
export const listBases = <M>(
  { bases, base }: PickedFrom,
  query: string,
  /** Nothing stands for the default branch. */
  pick: (name: string | null) => M,
): readonly PaletteGroup<M>[] => {
  if (!bases) {
    return [];
  }

  const { parent, isGuess, default: usual, others } = bases;

  const describe = (name: string, files?: number) => ({
    label: name,
    icon: icons.branch,
    detail: files === undefined ? undefined : plural(files, 'file'),
    current: name === base,
    message: name === usual.name ? pick(null) : pick(name),
  });

  const known = parent ? [usual, parent] : [usual];
  const counted = new Map(known.map(({ name, files }) => [name, files]));

  if (query.trim() !== '') {
    const names = [...counted.keys(), ...others];
    const files = names.map((path) => ({ path }));

    const found = findFiles(files, Array.from(files.keys()), query).map(({ index, marks }) => {
      const name = names[index] ?? '';

      return Object.assign(describe(name, counted.get(name)), { marks: { name: marks, note: [] } });
    });

    return [{ name: 'Branches', commands: found }];
  }

  const first = {
    name: isGuess ? 'Shares commits with this branch' : 'This branch is built on',
    commands: parent ? [describe(parent.name, parent.files)] : [],
  };

  const second = { name: 'Default branch', commands: [describe(usual.name, usual.files)] };

  return [
    ...(parent?.name === base ? [second, first] : [first, second]),
    { name: 'Other branches', commands: others.map((name) => describe(name)) },
  ];
};

/** Sends a message each time that a number outside the menu goes up. */
export const whenRaised = <M>(
  name: string,
  times: number,
  message: M,
): readonly Subscription.Subscription<M>[] => {
  if (times === 0) {
    return [];
  }

  return [Subscription.make(name, times, () => Stream.succeed(message))];
};
