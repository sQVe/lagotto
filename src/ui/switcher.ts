import { Schema } from 'effect';
import type { Html } from 'effect/ui/html';

import { lastOpened, relevantBranches } from '../core/branchList.ts';
import { ListedBranches } from '../core/review.ts';
import type { ListedBranch, Repository, Review } from '../core/review.ts';
import { icons } from '../kit/icons/icons.ts';
import { commandPalette } from '../kit/overlays/commandPalette.ts';
import type { PaletteGroup } from '../kit/overlays/commandPalette.ts';
import { plural } from '../kit/plural.ts';
import { commands } from './commands.ts';

interface Place {
  /** The worktree on screen. */
  readonly folder: string;
  /** Those before it, the last one first. */
  readonly visited: readonly string[];
  readonly project: string;
}

interface SwitcherDialog<M> extends Place {
  readonly typed: (query: string) => M;
  readonly entered: M;
  readonly closed: M;
  readonly picked: (folder: string) => M;
}

export const Switcher = Schema.Struct({
  open: Schema.Boolean,
  /** Stays true while the closed list fades out. */
  drawn: Schema.Boolean,
  query: Schema.String,
  /** What the host last found, until it answers again. */
  found: Schema.UndefinedOr(ListedBranches),
  problem: Schema.UndefinedOr(Schema.String),
  /** The files left to view in each folder, as last counted. */
  left: Schema.Array(Schema.Struct({ folder: Schema.String, left: Schema.Int })),
  /** The folders that were counted since the list opened. */
  counted: Schema.Array(Schema.String),
  /** Whether a count is under way, and whether that began before the list opened again. */
  counting: Schema.Literals(['no', 'now', 'before']),
  /** Whether Enter came before the branches, so that the first one opens once they are known. */
  isEntered: Schema.Boolean,
});

export const closedSwitcher: typeof Switcher.Type = {
  open: false,
  drawn: false,
  query: '',
  found: undefined,
  problem: undefined,
  left: [],
  counted: [],
  counting: 'no',
  isEntered: false,
};

const mostRecent = 3;
/** More than these would hide what matters. Typing finds the others. */
const mostListed = 5;

const minute = 60_000;
const hour = 3_600_000;
const day = 86_400_000;
const year = 31_536_000_000;

/** How long ago something was, in as few letters as say it. */
export const ageOf = (then: number, now: number): string => {
  const age = now - then;

  const [length, unit] = [
    [year, 'y'] as const,
    [day, 'd'] as const,
    [hour, 'h'] as const,
    [minute, 'min'] as const,
  ].find(([shortest]) => age >= shortest) ?? [0, ''];

  return length === 0 ? 'now' : Math.floor(age / length) + ' ' + unit;
};

/** The repository on screen, which the host names once it has read the choices. */
export const nameProject = (repositories: readonly (typeof Repository.Type)[]): string =>
  repositories.find(({ current }) => current)?.name ?? 'Branches';

const lastName = (folder: string) => folder.slice(folder.lastIndexOf('/') + 1);

/** The branch, or the folder without one, because Git calls all of those HEAD. */
export const nameReview = ({
  branch,
  folder,
}: Pick<typeof Review.Type, 'branch' | 'folder'>): string =>
  branch === 'HEAD' ? lastName(folder) : branch;

const wordsOf = (query: string) => query.toLowerCase().split(/\s+/u).filter(Boolean);

/** The letters of a name that the typed words found, counted in whole characters. */
const marksIn = (name: string, words: readonly string[]) => {
  const letters = Array.from(name);
  const lowered = letters.map((letter) => letter.toLowerCase());

  const marks = words.flatMap((word) => {
    const wanted = Array.from(word);

    const start = lowered.findIndex((_, index) =>
      wanted.every((letter, offset) => lowered[index + offset] === letter),
    );

    return start === -1 ? [] : wanted.map((_, offset) => start + offset);
  });

  return Array.from(new Set(marks));
};

/** The branches to go to. Nothing typed starts with the last one, so that Enter goes back. */
export const listGroups = <M>(
  { found: known, query, left }: Pick<typeof Switcher.Type, 'found' | 'query' | 'left'>,
  { folder: current, visited, project }: Place,
  picked: (folder: string) => M,
): readonly PaletteGroup<M>[] => {
  if (!known) {
    return [];
  }

  const { branches, now } = known;
  const leftIn = new Map(left.map((counted) => [counted.folder, counted.left]));
  const words = wordsOf(query);

  const describe = ({ folder, name, remote, changed, seen, comments }: ListedBranch) => {
    const place = lastName(folder);
    const isByFolder = words.some((word) => !name.toLowerCase().includes(word));
    const age = ageOf(changed, now);
    const unviewed = leftIn.get(folder);
    // The page itself says when the one on screen has newer changes.
    const isNew = seen?.isOutdated === true && folder !== current;

    return {
      label: folder,
      name,
      ...(isByFolder ? { note: place } : {}),
      marks: { name: marksIn(name, words), note: isByFolder ? marksIn(place, words) : [] },
      icon: icons.branch,
      ...(isNew && { mark: 'Changed since you were here' }),
      ...(comments > 0 && {
        count: { icon: icons.comments, number: comments, says: plural(comments, 'comment') },
      }),
      aside: unviewed === undefined ? '' : plural(unviewed, 'file') + ' left',
      detail: remote === 'deleted' ? 'Remote deleted · ' + age : age,
      current: folder === current,
      message: picked(folder),
    };
  };

  const opened = Array.from(new Set([current, ...visited, ...lastOpened(branches, now)]));
  const relevant = relevantBranches(branches, { opened, now });

  if (words.length > 0) {
    const others = branches
      .filter((branch) => !relevant.includes(branch))
      .toSorted((one, other) => other.changed - one.changed);

    const found = [...relevant, ...others].filter(({ name, folder }) => {
      const text = (name + ' ' + lastName(folder)).toLowerCase();

      return words.every((word) => text.includes(word));
    });

    // Enter would do nothing on the current one.
    const last = found.toSorted(
      (one, other) => Number(one.folder === current) - Number(other.folder === current),
    );

    return [{ name: project, commands: last.map(describe) }];
  }

  // The one that the reader just left is always there, so that Enter goes back to it.
  const recent = opened
    .flatMap((folder) => branches.filter((branch) => branch.folder === folder))
    .filter((branch) => visited.includes(branch.folder) || relevant.includes(branch))
    .filter(({ folder }) => folder !== current)
    .slice(0, mostRecent);

  // Many quiet ones that were opened would otherwise push out the ones to look at again.
  const first = [
    ...relevant.filter(({ folder }) => folder === current),
    ...relevant.filter(({ seen }) => seen?.isOutdated === true),
  ];

  const listed = Array.from(new Set([...first, ...relevant]))
    .filter((branch) => !recent.includes(branch))
    .slice(0, mostListed);

  return [
    { name: 'Recent', commands: recent.map(describe) },
    { name: project, commands: listed.map(describe) },
  ];
};

const listFolders = (switcher: typeof Switcher.Type, place: Place) =>
  listGroups(switcher, place, (folder) => folder).flatMap(({ commands: rows }) =>
    rows.map(({ message }) => message),
  );

/** What Enter picks when nobody moved through the list. */
export const firstBranch = (switcher: typeof Switcher.Type, place: Place): string | undefined =>
  listFolders(switcher, place)[0];

/** The next folder to count the files left in, while the list is open. */
export const nextToCount = (switcher: typeof Switcher.Type, place: Place): string | undefined => {
  if (!switcher.open || switcher.counting !== 'no') {
    return undefined;
  }

  const left = listFolders(switcher, place).filter((folder) => !switcher.counted.includes(folder));

  // The reader changes the number of the one on screen, so that is the one that is most often old.
  return left.find((folder) => folder === place.folder) ?? left[0];
};

const describeNothing = ({ found, problem, query }: typeof Switcher.Type) => {
  if (problem !== undefined) {
    return problem;
  }

  if (!found) {
    return 'Reading branches…';
  }

  return query.trim() === ''
    ? 'No branch has new changes. Type to find another.'
    : 'No matching branches.';
};

/** A list over the page to go to another branch. */
export const switcherDialog = <M>(
  h: Html.H<M>,
  { typed, entered, closed, picked, ...state }: typeof Switcher.Type & SwitcherDialog<M>,
): Html.Element<M, never, Html.EventsOf<'dialog'>, HTMLDialogElement, 'dialog'> => {
  const { open, drawn, query, found } = state;
  const { name } = commands.branches;

  const groups = drawn ? listGroups(state, state, picked) : [];

  // Without a list there is nothing to pick, so Enter waits for it.
  const waits = found ? undefined : entered;

  return commandPalette(h, {
    label: name,
    searches: name,
    nothing: describeNothing(state),
    open,
    drawn,
    query,
    groups: groups.filter(({ commands: rows }) => rows.length > 0),
    inColumn: false,
    typed,
    entered: waits,
    closed,
    back: undefined,
  });
};
