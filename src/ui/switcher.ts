import { Schema } from 'effect';
import type { Html } from 'effect/ui/html';

import { lastOpened, relevantBranches } from '../core/branchList.ts';
import { ListedBranches } from '../core/review.ts';
import type { ListedBranch, Repository, Review } from '../core/review.ts';
import { icons } from '../kit/icons/icons.ts';
import { commandPalette, mostRows } from '../kit/overlays/commandPalette.ts';
import type { PaletteGroup } from '../kit/overlays/commandPalette.ts';
import { plural } from '../kit/plural.ts';
import { commands } from './commands.ts';

type Project = typeof Repository.Type;

interface Place {
  /** The worktree on screen. */
  readonly folder: string;
  /** Those before it, the last one first. */
  readonly visited: readonly string[];
  /** Those that were added to Lagotto, by name. */
  readonly projects: readonly Project[];
}

interface SwitcherDialog<M> extends Place {
  readonly typed: (query: string) => M;
  readonly entered: M;
  readonly closed: M;
  readonly picked: (folder: string) => M;
  /** Fills the field with the name of a project. */
  readonly named: (name: string) => M;
  readonly turnedQuiet: M;
}

type Listing = Pick<
  typeof Switcher.Type,
  'found' | 'finding' | 'gaveUp' | 'query' | 'left' | 'showsQuiet' | 'problem'
>;

interface Rows<M> {
  readonly picked: (folder: string) => M;
  readonly named: (name: string) => M;
  readonly turnedQuiet: M;
}

type Command<M> = PaletteGroup<M>['commands'][number];

/** Whether the branches of the open project are known. */
const isListed = ({
  found,
  projects,
}: Pick<typeof Switcher.Type, 'found'> & Pick<Place, 'projects'>): boolean =>
  projects.some(
    ({ current, folder }) => current && found.some(({ repository }) => repository === folder),
  );

/** Whether enough is known to put the right branch first: the last one, or one of this project. */
export const isReady = ({
  found,
  finding,
  gaveUp,
  projects,
  problem,
}: Pick<typeof Switcher.Type, 'found' | 'finding' | 'gaveUp' | 'problem'> &
  Pick<Place, 'projects'>): boolean => {
  const open = projects.find(({ current }) => current)?.folder;
  // Another project can answer late, and then names the one before an earlier review.
  const before = found.find(({ repository }) => repository === open)?.before;
  const isFound = found.some(({ repository }) => repository === before);
  const isBeingRead = before !== undefined && finding.includes(before);
  const isWaiting = isBeingRead && !isFound && !gaveUp;
  const isKnown = isListed({ found, projects }) && !isWaiting;

  return problem !== undefined || isKnown;
};

export const Switcher = Schema.Struct({
  open: Schema.Boolean,
  opening: Schema.Int,
  /** Stays true while the closed list fades out. */
  drawn: Schema.Boolean,
  query: Schema.String,
  /** What the host last found in each project, until it answers again. */
  found: Schema.Array(Schema.Struct({ repository: Schema.String, ...ListedBranches.fields })),
  /** The projects that the host is reading. */
  finding: Schema.Array(Schema.String),
  /** Whether the project before this one took too long, so that the list does without it. */
  gaveUp: Schema.Boolean,
  /** Whether the projects without anything to review now are listed too. */
  showsQuiet: Schema.Boolean,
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
  found: [],
  finding: [],
  opening: 0,
  gaveUp: false,
  showsQuiet: false,
  problem: undefined,
  left: [],
  counted: [],
  counting: 'no',
  isEntered: false,
};

const mostRecent = 3;
/** More than these would hide what matters. Typing finds the others. */
const mostListed = 5;
const mostElsewhere = 3;

/** What was last found in a folder. */
export const findListed = (
  { found }: Pick<typeof Switcher.Type, 'found'>,
  folder: string,
): ListedBranch | undefined =>
  found.flatMap(({ branches }) => branches).find((branch) => branch.folder === folder);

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

/** The projects to list. The host names the one on screen once it has read the choices. */
export const projectsOf = (repositories: readonly Project[]): readonly Project[] =>
  repositories.some(({ current }) => current)
    ? repositories
    : [{ folder: '', name: 'Branches', path: '', current: true }, ...repositories];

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

const drawBranch = (
  { folder, name, remote, changed, seen, comments }: ListedBranch,
  { now, current, words }: { now: number; current: string; words: readonly string[] },
) => {
  const place = lastName(folder);
  const isByFolder = words.some((word) => !name.toLowerCase().includes(word));
  const age = ageOf(changed, now);
  // The page itself says when the one on screen has newer changes.
  const isNew = seen?.isOutdated === true && folder !== current;

  return {
    id: folder,
    label: folder,
    name,
    ...(isByFolder ? { note: place } : {}),
    marks: { name: marksIn(name, words), note: isByFolder ? marksIn(place, words) : [] },
    icon: icons.branch,
    ...(isNew && { mark: 'Changed since you were here' }),
    ...(comments > 0 && {
      count: { icon: icons.comments, number: comments, says: plural(comments, 'comment') },
    }),
    detail: remote === 'deleted' ? 'Remote deleted · ' + age : age,
    current: folder === current,
  };
};

/** All branches that the words find, those that matter first. */
const searchBranches = (
  branches: readonly ListedBranch[],
  relevant: readonly ListedBranch[],
  words: readonly string[],
) => {
  const others = branches
    .filter((branch) => !relevant.includes(branch))
    .toSorted((one, other) => other.changed - one.changed);

  return [...relevant, ...others].filter(({ name, folder }) => {
    const text = (name + ' ' + lastName(folder)).toLowerCase();

    return words.every((word) => text.includes(word));
  });
};

/** Whether something in the text starts with a word. */
const startsIn = (text: string, word: string) =>
  text
    .split(word)
    .slice(0, -1)
    .some((before) => !/[\p{L}\p{N}]$/u.test(before));

/** What a branch itself is called. The name of its project in that of its folder says nothing. */
const textOf = ({ name: project }: Project, { name, folder }: ListedBranch) =>
  (name + ' ' + lastName(folder).replace(project, '')).toLowerCase();

/** How well words fit. Letters inside a word are often there by chance, as "go" in "logout". */
const fitOf = (text: string, words: readonly string[]) =>
  words.reduce((fit, word) => fit + Number(text.includes(word)) + Number(startsIn(text, word)), 0);

/** The projects with nothing to review now, behind one row, so that they do not fill the list. */
const listQuiet = <M>(
  projects: readonly Project[],
  isOpen: boolean,
  { named, turnedQuiet }: Rows<M>,
): PaletteGroup<M> => {
  const rows = projects.map(({ folder, name, path }) => ({
    label: folder,
    name,
    note: path,
    icon: icons.folder,
    message: named(name),
  }));

  const turn = {
    label: 'quiet',
    name: isOpen ? 'Fewer projects' : plural(projects.length, 'more project'),
    icon: isOpen ? icons.collapse : icons.expand,
    message: turnedQuiet,
  };

  return { name: '', commands: [...(isOpen ? rows : []), turn] };
};

const prepareGroups = <M>(
  { found, left, problem }: Listing,
  { folder: current, visited, projects }: Place,
  rows: Rows<M>,
) => {
  const isOpenListed = isListed({ found, projects });
  const leftIn = new Map(left.map((counted) => [counted.folder, counted.left]));
  const foundIn = new Map(found.map((listed) => [listed.repository, listed]));
  // Most readers look for a branch of the project that is open.
  const ordered = projects.toSorted((one, other) => Number(other.current) - Number(one.current));

  const known = ordered.flatMap((project) => {
    const listed = foundIn.get(project.folder);

    return listed ? [{ project, ...listed }] : [];
  });

  const everything = known.flatMap(({ branches }) => branches);
  const now = Math.max(0, ...known.map((listed) => listed.now));
  const opened = Array.from(new Set([current, ...visited, ...lastOpened(everything, now)]));

  const listed = known.map(({ project, branches }) => ({
    project,
    branches,
    relevant: relevantBranches(branches, { opened, now }),
  }));

  const describe = (branch: ListedBranch, named: readonly string[] = []): Command<M> => {
    const unviewed = leftIn.get(branch.folder);

    return {
      ...drawBranch(branch, { now, current, words: named }),
      aside: unviewed === undefined ? '' : plural(unviewed, 'file') + ' left',
      message: rows.picked(branch.folder),
    };
  };

  /** Two projects can have the same name. */
  const headingOf = ({ name, path }: Project) =>
    projects.filter((other) => other.name === name).length > 1 ? name + ' · ' + path : name;

  const failed = projects.flatMap((project) =>
    project.current && !isOpenListed && problem !== undefined
      ? [
          {
            name: headingOf(project),
            commands: [
              {
                label: problem,
                name: problem,
                icon: icons.branch,
                disabled: true,
                message: rows.turnedQuiet,
              },
            ],
          },
        ]
      : [],
  );

  return { listed, describe, headingOf, failed, opened, everything, current, visited, projects };
};

const searchGroups = <M>(
  { listed, describe, headingOf, failed, current, projects }: ReturnType<typeof prepareGroups<M>>,
  words: readonly string[],
): readonly PaletteGroup<M>[] => {
  const isCurrent = ({ folder }: ListedBranch) => folder === current;

  const groups = listed.map(({ project, branches, relevant }) => {
    const name = headingOf(project);
    const isNamed = wordsOf(project.name).every((word) => words.includes(word));
    // Nobody types a part of the only project's name to find it, but a click fills it in whole.
    const isAsked = projects.length > 1 || isNamed;

    // Words that name the project leave the others to find its branches.
    const others = words.filter((word) => {
      const isInName = project.name.toLowerCase().includes(word);

      return !isAsked || !(isInName || startsIn(name.toLowerCase(), word));
    });

    const matching = searchBranches(branches, relevant, others);
    const rankOf = (branch: ListedBranch) => fitOf(textOf(project, branch), words);

    // Enter would do nothing on the current one, so that is last.
    const sorted = matching.toSorted(
      (one, other) =>
        Number(isCurrent(one)) - Number(isCurrent(other)) || rankOf(other) - rankOf(one),
    );

    const drawFound = (branch: ListedBranch) => {
      const text = textOf(project, branch);
      const own = words.filter((word) => text.includes(word));

      return describe(branch, [...new Set([...own, ...others])]);
    };

    const [first] = sorted;
    // One that is named whole goes before the best match of another.
    const best = isNamed ? Infinity : first && rankOf(first);

    return {
      rank: first === undefined || isCurrent(first) ? -1 : (best ?? 0),
      group: { name, commands: sorted.map(drawFound) },
    };
  });

  const sorted = groups.toSorted((one, other) => other.rank - one.rank || 0);

  // Enter picks the first row, so what is wrong comes after what was found.
  return [...sorted.map(({ group }) => group), ...failed];
};

const browseGroups = <M>(
  {
    listed,
    describe,
    headingOf,
    failed,
    current,
    visited,
    opened,
    everything,
  }: ReturnType<typeof prepareGroups<M>>,
  showsQuiet: boolean,
  rows: Rows<M>,
): readonly PaletteGroup<M>[] => {
  const isRelevant = new Set(listed.flatMap(({ relevant }) => relevant));

  // The one that the reader just left is always there, so that Enter goes back to it.
  const recent = opened
    .flatMap((folder) => everything.filter((branch) => branch.folder === folder))
    .filter((branch) => visited.includes(branch.folder) || isRelevant.has(branch))
    .filter(({ folder }) => folder !== current)
    .slice(0, mostRecent);

  const projectOf = (branch: ListedBranch) =>
    listed.find(({ branches }) => branches.includes(branch))?.project;

  const describeRecent = (branch: ListedBranch) => {
    const project = projectOf(branch);

    return {
      ...describe(branch),
      ...(project && !project.current && { note: headingOf(project), keepsNote: true }),
    };
  };

  const groups = listed.map(({ project, relevant }) => {
    // Many quiet ones that were opened would otherwise push out the ones to look at again.
    const first = [
      ...relevant.filter(({ folder }) => folder === current),
      ...relevant.filter(({ seen }) => seen?.isOutdated === true),
    ];

    const most = project.current ? mostListed : mostElsewhere;

    const shown = Array.from(new Set([...first, ...relevant]))
      .filter((branch) => !recent.includes(branch))
      .slice(0, most);

    return {
      name: headingOf(project),
      picked: { message: rows.named(project.name), says: 'Show all its branches' },
      commands: shown.map((branch) => describe(branch)),
    };
  });

  const quiet = listed.filter(({ project, relevant }) => !project.current && relevant.length === 0);

  const hidden =
    quiet.length === 0
      ? []
      : [
          listQuiet(
            quiet.map(({ project }) => project),
            showsQuiet,
            rows,
          ),
        ];

  return [
    ...failed,
    { name: 'Recent', commands: recent.map(describeRecent) },
    ...groups,
    ...hidden,
  ];
};

/** The branches to go to. Nothing typed starts with the last one, so that Enter goes back. */
export const listGroups = <M>(
  listing: Listing,
  place: Place,
  rows: Rows<M>,
): readonly PaletteGroup<M>[] => {
  // An early Enter would otherwise open another branch than the one before.
  if (!isReady({ ...listing, projects: place.projects })) {
    return [];
  }

  const groups = prepareGroups(listing, place, rows);
  const words = wordsOf(listing.query);

  return words.length > 0
    ? searchGroups(groups, words)
    : browseGroups(groups, listing.showsQuiet, rows);
};

const listFolders = (switcher: typeof Switcher.Type, place: Place) => {
  const rows = {
    picked: (folder: string) => folder,
    named: () => undefined,
    turnedQuiet: undefined,
  };

  return listGroups<string | undefined>(switcher, place, rows).flatMap(({ commands: listed }) =>
    listed.flatMap(({ message }) => (message === undefined ? [] : [message])),
  );
};

/** What Enter picks when nobody moved through the list. */
export const firstBranch = (switcher: typeof Switcher.Type, place: Place): string | undefined =>
  listFolders(switcher, place)[0];

/** The next folder to count the files left in, while the list is open. */
export const nextToCount = (switcher: typeof Switcher.Type, place: Place): string | undefined => {
  if (!switcher.open || switcher.counting !== 'no') {
    return undefined;
  }

  // The list draws no more rows.
  const drawn = listFolders(switcher, place).slice(0, mostRows);
  const left = drawn.filter((folder) => !switcher.counted.includes(folder));

  // The reader changes the number of the one on screen, so that is the one that is most often old.
  return left.find((folder) => folder === place.folder) ?? left[0];
};

const describeNothing = (state: typeof Switcher.Type & Pick<Place, 'projects'>) => {
  const { problem, query } = state;

  if (problem !== undefined) {
    return problem;
  }

  if (!isReady(state)) {
    return 'Reading branches…';
  }

  return query.trim() === ''
    ? 'No branch has new changes. Type to find another.'
    : 'No matching branches.';
};

/** A list over the page to go to another branch. */
export const switcherDialog = <M>(
  h: Html.H<M>,
  {
    typed,
    entered,
    closed,
    picked,
    named,
    turnedQuiet,
    ...state
  }: typeof Switcher.Type & SwitcherDialog<M>,
): Html.Element<M, never, Html.EventsOf<'dialog'>, HTMLDialogElement, 'dialog'> => {
  const { open, drawn, query } = state;
  const { name } = commands.branches;

  const groups = drawn ? listGroups(state, state, { picked, named, turnedQuiet }) : [];

  // Without a list there is nothing to pick, so Enter waits for it.
  const waits = groups.length > 0 ? undefined : entered;

  return commandPalette(h, {
    label: name,
    searches: 'Go to branch or project',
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
