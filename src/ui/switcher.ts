import { Schema } from 'effect';
import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';

import { lastOpened, relevantBranches } from '../core/branchList.ts';
import { ListedBranches } from '../core/review.ts';
import type { ListedBranch, Repository, Review } from '../core/review.ts';
import type { AwayBranch, Work } from '../core/t3/work.ts';
import { icons } from '../kit/icons/icons.ts';
import { commandPalette, mostRows } from '../kit/overlays/commandPalette.ts';
import type { PaletteGroup } from '../kit/overlays/commandPalette.ts';
import { menuForProject } from '../kit/overlays/contextMenu.ts';
import { plural } from '../kit/plural.ts';
import { activeAway, activeBranches, mostActive, titleFor } from './branchWork/activeBranches.ts';
import type { ActiveAway } from './branchWork/activeBranches.ts';
import { CheckingOut } from './branchWork/awayBranches.ts';
import { workOn } from './branchWork/branchWork.ts';
import { commands, openProjectName } from './commands.ts';

type Project = typeof Repository.Type;

interface Place {
  /** The worktree on screen. */
  readonly folder: string;
  /** Those before it, the last one first. */
  readonly visited: readonly string[];
  /** Those that were added to Lagotto, by name. */
  readonly projects: readonly Project[];
  /** What T3 does in them. */
  readonly work: readonly Work[];
}

interface SwitcherDialog<M> extends Place {
  readonly typed: (query: string) => M;
  readonly entered: M;
  readonly closed: M;
  readonly picked: (folder: string) => M;
  readonly pickedAway: (away: AwayBranch) => M;
  /** Fills the field with the name of a project. */
  readonly named: (name: string) => M;
  readonly turnedQuiet: M;
  /** Asks for a folder, where that can be done. */
  readonly openedProject?: M | undefined;
  readonly rightClick: View.Node<M> | null;
  /** What just happened to a project. */
  readonly notice: View.Input<M>;
}

type Listing = Pick<
  typeof Switcher.Type,
  'found' | 'finding' | 'gaveUp' | 'query' | 'left' | 'showsQuiet' | 'problem' | 'checkingOut'
>;

interface Rows<M> {
  readonly picked: (folder: string) => M;
  readonly pickedAway: (away: AwayBranch) => M;
  readonly named: (name: string) => M;
  readonly turnedQuiet: M;
  readonly openedProject?: M | undefined;
}

interface BranchRow {
  readonly branch: ListedBranch;
  readonly words?: readonly string[];
  readonly note?: string;
}

interface BranchGroup {
  readonly name: string;
  readonly project?: Project;
  /** The folder of the project that the name is about. */
  readonly about?: string;
  readonly items: readonly BranchRow[];
  /** Those that only other computers have, which come after these. */
  readonly away?: readonly ActiveAway[];
}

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
  query,
  work,
}: Pick<typeof Switcher.Type, 'found' | 'finding' | 'gaveUp' | 'problem' | 'query'> &
  Pick<Place, 'projects' | 'work'>): boolean => {
  const open = projects.find(({ current }) => current)?.folder;
  // Another project can answer late, and then names the one before an earlier review.
  const before = found.find(({ repository }) => repository === open)?.before;
  const isFound = found.some(({ repository }) => repository === before);
  const isBeingRead = before !== undefined && finding.includes(before);

  // A project that has yet to answer can outrank a partial branch match, or have the thread whose
  // state changed last.
  const isAnyFirst = query.trim() !== '' || work.length > 0;

  const pending = isAnyFirst
    ? finding.some((folder) => !found.some((item) => item.repository === folder))
    : isBeingRead && !isFound;

  const isWaiting = pending && !gaveUp;
  const isKnown = isListed({ found, projects }) && !isWaiting;

  return problem !== undefined || isKnown;
};

/** Whether nobody asked for branches yet. One that failed waits for the reader to ask again. */
export const isUnread = ({
  found,
  finding,
  problem,
}: Pick<typeof Switcher.Type, 'found' | 'finding' | 'problem'>): boolean =>
  found.length === 0 && finding.length === 0 && problem === undefined;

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
  checkingOut: Schema.UndefinedOr(CheckingOut),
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
  checkingOut: undefined,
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
  {
    now,
    current,
    words,
    title,
  }: { now: number; current: string; words: readonly string[]; title: string | undefined },
) => {
  const place = lastName(folder);
  const isIn = (text: string) => words.every((word) => text.toLowerCase().includes(word));
  const found = isIn(name + ' ' + place) ? place : (title ?? place);
  const isByName = isIn(name);
  const age = ageOf(changed, now);
  // The page itself says when the one on screen has newer changes.
  const isNew = seen?.isOutdated === true && folder !== current;

  return {
    id: folder,
    label: folder,
    name,
    ...(isByName ? {} : { note: found }),
    marks: { name: marksIn(name, words), note: isByName ? [] : marksIn(found, words) },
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
  /** What T3 calls the threads on a branch. */
  titlesOf: (branch: ListedBranch) => readonly string[],
) => {
  const others = branches
    .filter((branch) => !relevant.includes(branch))
    .toSorted((one, other) => other.changed - one.changed);

  return [...relevant, ...others].filter((branch) => {
    const { name, folder } = branch;
    const text = [name, lastName(folder), ...titlesOf(branch)].join(' ').toLowerCase();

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
const textOf = (
  { name: project }: Project,
  { name, folder }: ListedBranch,
  titles: readonly string[],
) => [name, lastName(folder).replace(project, ''), ...titles].join(' ').toLowerCase();

/** How well words fit. Letters inside a word are often there by chance, as "go" in "logout". */
const fitOf = (text: string, words: readonly string[]) =>
  words.reduce((fit, word) => fit + Number(text.includes(word)) + Number(startsIn(text, word)), 0);

/** The projects with nothing to review now, behind one row, so that they do not fill the list. */
const listQuiet = <M>(
  projects: readonly Project[],
  isOpen: boolean,
  { named, turnedQuiet }: Rows<M>,
  headingOf: (project: Project) => string,
): PaletteGroup<M> => {
  const rows = projects.map((project) => ({
    label: project.folder,
    name: project.name,
    note: project.path,
    icon: icons.folder,
    menu: menuForProject(project.folder),
    message: named(headingOf(project)),
  }));

  const turn = {
    label: 'quiet',
    name: isOpen ? 'Fewer projects' : plural(projects.length, 'more project'),
    icon: isOpen ? icons.collapse : icons.expand,
    message: turnedQuiet,
  };

  return { name: '', commands: [...(isOpen ? rows : []), turn] };
};

const prepareGroups = ({ found }: Listing, { folder: current, visited, projects, work }: Place) => {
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

  const listed = known.map(({ project, repository, branches }) => ({
    project,
    repository,
    branches,
    relevant: relevantBranches(branches, { opened, now }),
  }));

  /** Two projects can have the same name. */
  const headingOf = ({ name, path }: Project) =>
    projects.filter((other) => other.name === name).length > 1 ? name + ' · ' + path : name;

  const active = activeBranches(work, listed);
  const titles = new Map(active.map((one) => [one.branch.folder, one.titles]));

  return {
    listed,
    headingOf,
    opened,
    everything,
    current,
    visited,
    projects,
    now,
    work,
    active,
    away: activeAway(work, listed),
    titlesOf: ({ folder }: ListedBranch) => titles.get(folder) ?? [],
  };
};

const searchGroups = (
  { listed, headingOf, current, projects, titlesOf }: ReturnType<typeof prepareGroups>,
  query: string,
): readonly BranchGroup[] => {
  const picked = projects
    .filter((project) => {
      const heading = headingOf(project);

      return heading !== project.name && query.startsWith(heading + ' ');
    })
    .toSorted((one, other) => other.path.length - one.path.length)[0];

  const remaining = picked ? query.slice(headingOf(picked).length) : query;
  const words = wordsOf(remaining);
  const scope = listed.filter(({ project }) => !picked || picked === project);
  const isCurrent = ({ folder }: ListedBranch) => folder === current;

  const groups = scope.map(({ project, branches, relevant }) => {
    const name = headingOf(project);
    const isNamed = wordsOf(project.name).every((word) => words.includes(word));
    // Nobody types a part of the only project's name to find it, unless they chose that name. A click
    // fills it in whole.
    const isRenamed = project.folderName !== undefined;
    const usesProject = projects.length > 1 || isNamed || isRenamed;
    const isAsked = !picked && usesProject;

    // Words that name the project leave the others to find its branches.
    const others = words.filter((word) => {
      const isInName = project.name.toLowerCase().includes(word);

      return !isAsked || !(isInName || startsIn(name.toLowerCase(), word));
    });

    const matching = searchBranches(branches, relevant, others, titlesOf);

    const rankOf = (branch: ListedBranch) =>
      fitOf(textOf(project, branch, titlesOf(branch)), words);

    // Enter would do nothing on the current one, so that is last.
    const sorted = matching.toSorted(
      (one, other) =>
        Number(isCurrent(one)) - Number(isCurrent(other)) || rankOf(other) - rankOf(one),
    );

    const matched = (branch: ListedBranch) => {
      const text = textOf(project, branch, titlesOf(branch));
      const own = words.filter((word) => text.includes(word));

      return { branch, words: [...new Set([...own, ...others])] };
    };

    const [first] = sorted;
    // One that is named whole goes before the best match of another.
    const best = isNamed ? Infinity : first && rankOf(first);

    return {
      rank: first === undefined || isCurrent(first) ? -1 : (best ?? 0),
      group: { name, about: project.folder, items: sorted.map(matched) },
    };
  });

  const sorted = groups.toSorted((one, other) => other.rank - one.rank || 0);

  return sorted.map(({ group }) => group);
};

const browseGroups = (prepared: ReturnType<typeof prepareGroups>): readonly BranchGroup[] => {
  const { listed, headingOf, current, visited, opened, everything, work } = prepared;
  const others = prepared.active.filter(({ branch }) => branch.folder !== current);
  const { here: active, away } = mostActive(work, others, prepared.away);
  const isActive = new Set(active.map(({ branch }) => branch));
  const isRelevant = new Set(listed.flatMap(({ relevant }) => relevant));

  // The one that the reader just left is always there, so that Enter goes back to it.
  const recent = opened
    .flatMap((folder) => everything.filter((branch) => branch.folder === folder))
    .filter((branch) => visited.includes(branch.folder) || isRelevant.has(branch))
    .filter((branch) => branch.folder !== current && !isActive.has(branch))
    .slice(0, mostRecent);

  const projectOf = (branch: ListedBranch) =>
    listed.find(({ branches }) => branches.includes(branch))?.project;

  const describeRecent = (branch: ListedBranch) => {
    const project = projectOf(branch);

    return {
      branch,
      ...(project && !project.current && { note: headingOf(project) }),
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
      .filter((branch) => !recent.includes(branch) && !isActive.has(branch))
      .slice(0, most);

    return {
      name: headingOf(project),
      project,
      about: project.folder,
      items: shown.map((branch) => ({ branch })),
    };
  });

  const last = { name: 'Recent', items: recent.map(describeRecent) };

  const rows = active.map(({ branch, repository, last: { title } }) => {
    const project = listed.find((one) => one.project.folder === repository)?.project;
    const isElsewhere = project !== undefined && !project.current;

    return { branch, note: isElsewhere ? headingOf(project) + ' · ' + title : title };
  });

  if (active.length > 0) {
    return [{ name: 'In T3', items: rows, away }, last, ...groups];
  }

  if (away.length === 0) {
    return [last, ...groups];
  }

  // Enter picks the first one, and must not check out a branch that is only on another computer.
  const isBare = [last, ...groups].every(({ items }) => items.length === 0);
  const own = everything.filter(({ folder }) => isBare && folder === current);
  const isSafe = !isBare || own.length > 0;

  return [
    { ...last, items: [...last.items, ...own.map(describeRecent)] },
    ...groups,
    { name: 'In T3', items: [], away: isSafe ? away : [] },
  ];
};

const orderedBranches = (listing: Listing, place: Place) => {
  const prepared = prepareGroups(listing, place);
  const searching = listing.query.trim() !== '';
  const groups = searching ? searchGroups(prepared, listing.query) : browseGroups(prepared);

  const { now, headingOf, titlesOf, away } = prepared;

  return { groups, searching, now, headingOf, titlesOf, away };
};

const nothingNew = 'No branch has new changes. Type to find another.';

/** Ends the list with the way to another project. With only that, the list cannot say by itself how to find a branch. */
const listAdding = <M>(
  { openedProject, turnedQuiet }: Rows<M>,
  hidden: PaletteGroup<M>['commands'],
  saysHow: boolean,
): PaletteGroup<M>['commands'] => {
  if (openedProject === undefined) {
    return hidden;
  }

  const hint = {
    label: nothingNew,
    name: nothingNew,
    icon: icons.info,
    disabled: true,
    message: turnedQuiet,
  };

  const adding = {
    label: openProjectName,
    name: openProjectName,
    icon: icons.folderOpen,
    message: openedProject,
  };

  return [...(saysHow ? [hint] : []), ...hidden, adding];
};

/** Until the host answers, the open project has no folder to act on. */
const menuOf = (folder: string) => (folder === '' ? {} : { menu: menuForProject(folder) });

/** The branches that only other computers have, which the reader can get. */
const listAway = <M>(
  branches: readonly ActiveAway[],
  { query, checkingOut }: Listing,
  { projects, work }: Place,
  { pickedAway }: Rows<M>,
  headingOf: (project: Project) => string,
): PaletteGroup<M>['commands'] => {
  const words = wordsOf(query);
  const asked = checkingOut?.problem === undefined ? checkingOut : undefined;

  return branches.flatMap(({ away, titles }) => {
    const { repository, branch: name } = away;
    const title = titleFor(titles, words) ?? '';
    const project = projects.find(({ folder }) => folder === repository);
    const place = { repository, folder: '', name };
    const status = workOn(work, place);
    const text = [name, project?.name, status?.says, ...titles].join(' ').toLowerCase();
    const isAsked = asked?.repository === repository && asked.branch === name;

    if (project === undefined || words.some((word) => !text.includes(word))) {
      return [];
    }

    const row = {
      id: 'away\n' + repository + '\n' + name,
      label: name,
      name,
      note: project.current ? title : headingOf(project) + ' · ' + title,
      keepsNote: true,
      marks: { name: marksIn(name, words), note: [] },
      icon: icons.branch,
      status,
      detail: isAsked ? 'Checking out…' : 'Check out here',
      disabled: asked !== undefined,
      message: pickedAway(away),
    };

    return [row];
  });
};

/** The branches to go to. Nothing typed starts with the last one, so that Enter goes back. */
export const listGroups = <M>(
  listing: Listing,
  place: Place,
  rows: Rows<M>,
): readonly PaletteGroup<M>[] => {
  if (!isReady({ ...listing, ...place })) {
    return [];
  }

  const { problem, found } = listing;

  const { groups, now, headingOf, titlesOf, searching, ...ordered } = orderedBranches(
    listing,
    place,
  );

  const leftIn = new Map(listing.left.map(({ folder, left }) => [folder, left]));
  const quiet: Project[] = [];

  const repositoryOf = new Map(
    found.flatMap(({ repository, branches }) =>
      branches.map(({ folder }) => [folder, repository] as const),
    ),
  );

  const drawAway = (branches: readonly ActiveAway[]) =>
    listAway(branches, listing, place, rows, headingOf);

  const drawGroup = ({
    name,
    project,
    about = '',
    items,
    away = [],
  }: BranchGroup): PaletteGroup<M> => {
    if (project && !project.current && items.length === 0) {
      quiet.push(project);
    }

    return {
      name,
      ...menuOf(about),
      ...(project && { picked: { message: rows.named(name), says: 'Show all its branches' } }),
      commands: [
        ...items.map(({ branch, words = [], note }) => {
          const unviewed = leftIn.get(branch.folder);
          const { folder } = branch;
          const branchName = branch.isDetached ? undefined : branch.name;
          const repository = repositoryOf.get(folder) ?? '';
          const status = workOn(place.work, { repository, folder, name: branchName });
          const title = titleFor(titlesOf(branch), words);

          return {
            ...drawBranch(branch, { now, current: place.folder, words, title }),
            ...(note !== undefined && { note, keepsNote: true }),
            status,
            aside: unviewed === undefined ? '' : plural(unviewed, 'file') + ' left',
            message: rows.picked(branch.folder),
          };
        }),
        ...drawAway(away),
      ],
    };
  };

  const rendered = groups.map(drawGroup);

  const elsewhere = searching ? drawAway(ordered.away) : [];

  if (elsewhere.length > 0) {
    rendered.push({ name: 'On other computers', commands: elsewhere });
  }

  const isBare = rendered.every(({ commands: listed }) => listed.length === 0);
  const saysHow = isBare && problem === undefined;

  const hidden =
    quiet.length > 0 ? listQuiet(quiet, listing.showsQuiet, rows, headingOf).commands : [];

  // Enter picks the first match, so a search that finds nothing must not end up here by chance.
  const last = searching ? hidden : listAdding(rows, hidden, saysHow);

  if (last.length > 0) {
    rendered.push({ name: '', commands: last });
  }

  const open = place.projects.find(({ current }) => current);

  if (open && problem !== undefined && !isListed({ found, projects: place.projects })) {
    const command = {
      label: problem,
      name: problem,
      icon: icons.branch,
      disabled: true,
      message: rows.turnedQuiet,
    };

    const failed = { name: headingOf(open), ...menuOf(open.folder), commands: [command] };

    // Enter picks the first match, so an error goes below search results.
    return searching ? [...rendered, failed] : [failed, ...rendered];
  }

  return rendered;
};

const listFolders = (switcher: typeof Switcher.Type, place: Place) => {
  if (!isReady({ ...switcher, ...place })) {
    return [];
  }

  const { groups } = orderedBranches(switcher, place);

  return groups.flatMap(({ items }) => items.map(({ branch }) => branch.folder));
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

const describeNothing = (state: typeof Switcher.Type & Pick<Place, 'projects' | 'work'>) => {
  const { problem, query } = state;

  if (problem !== undefined) {
    return problem;
  }

  if (!isReady(state)) {
    return 'Reading branches…';
  }

  return query.trim() === '' ? nothingNew : 'No matching branches.';
};

/** A list over the page to go to another branch. */
export const switcherDialog = <M>(
  h: Html.H<M>,
  {
    typed,
    entered,
    closed,
    picked,
    pickedAway,
    named,
    turnedQuiet,
    openedProject,
    rightClick,
    notice,
    ...state
  }: typeof Switcher.Type & SwitcherDialog<M>,
): Html.Element<M, never, Html.EventsOf<'dialog'>, HTMLDialogElement, 'dialog'> => {
  const { open, drawn, opening, query } = state;
  const { name } = commands.branches;
  const searches = state.work.length > 0 ? 'branch, thread or project' : 'branch or project';

  const groups = drawn
    ? listGroups(state, state, { picked, pickedAway, named, turnedQuiet, openedProject })
    : [];

  // Without a list there is nothing to pick, so Enter waits for it.
  const waits = groups.length > 0 ? undefined : entered;

  return commandPalette(h, {
    label: name,
    searches: 'Go to ' + searches,
    nothing: describeNothing(state),
    says: state.checkingOut?.problem,
    open,
    drawn,
    opening,
    query,
    groups: groups.filter(({ commands: rows }) => rows.length > 0),
    inColumn: false,
    typed,
    entered: waits,
    closed,
    back: undefined,
    rightClick,
    notice,
  });
};
