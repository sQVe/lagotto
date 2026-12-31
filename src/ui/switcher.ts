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
import { drawBranch, drawProject, lastName, marksIn, wordsOf } from './branchRow/branchRow.ts';
import { listProjects } from './branchRow/projectRows.ts';
import type { ProjectRow } from './branchRow/projectRows.ts';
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
  /** Asks for a folder, where that can be done. */
  readonly openedProject?: M | undefined;
  readonly rightClick: View.Node<M> | null;
  /** What just happened to a project. */
  readonly notice: View.Input<M>;
}

type Listing = Pick<
  typeof Switcher.Type,
  'found' | 'finding' | 'gaveUp' | 'query' | 'left' | 'problem' | 'checkingOut'
>;

interface Rows<M> {
  readonly picked: (folder: string) => M;
  readonly pickedAway: (away: AwayBranch) => M;
  readonly named: (name: string) => M;
  readonly openedProject?: M | undefined;
}

interface BranchRow {
  readonly branch: ListedBranch;
  /** Shown instead of its own name. */
  readonly name?: string;
  readonly words?: readonly string[];
  readonly note?: string;
}

interface BranchGroup {
  readonly name: string;
  readonly project?: Project;
  /** The folder of the project that the name is about. */
  readonly about?: string;
  readonly items: readonly BranchRow[];
  readonly projects?: readonly ProjectRow[];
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

  // A project that has yet to answer can outrank a partial branch match. Without a review to go back
  // to, it can also have the thread whose state changed last.
  const isT3First = work.length > 0 && before === undefined;
  const isAnyFirst = query.trim() !== '' || isT3First;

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
  problem: undefined,
  left: [],
  counted: [],
  counting: 'no',
  checkingOut: undefined,
  isEntered: false,
};

/** More than these would hide what matters. Typing finds the others. */
const mostRecent = 3;
const mostListed = 5;
/** How much better a project fits that is named whole than any match of words. */
const wholeName = 1000;
/** Fewer, so that the threads in T3 and the projects show without scrolling. */
const mostRecentAmongProjects = 2;

/** What was last found in a folder. */
export const findListed = (
  { found }: Pick<typeof Switcher.Type, 'found'>,
  folder: string,
): ListedBranch | undefined =>
  found.flatMap(({ branches }) => branches).find((branch) => branch.folder === folder);

/** The projects to list. The host names the one on screen once it has read the choices. */
export const projectsOf = (repositories: readonly Project[]): readonly Project[] =>
  repositories.some(({ current }) => current)
    ? repositories
    : [{ folder: '', name: 'Branches', path: '', current: true }, ...repositories];

/** The branch, or the folder without one, because Git calls all of those HEAD. */
export const nameReview = ({
  branch,
  folder,
}: Pick<typeof Review.Type, 'branch' | 'folder'>): string =>
  branch === 'HEAD' ? lastName(folder) : branch;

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

  const rows = listProjects(projects, ({ folder }) => foundIn.get(folder)?.branches ?? [], {
    folder: current,
    visited,
  });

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
    rows,
    now,
    work,
    active,
    away: activeAway(work, listed),
    titlesOf: ({ folder }: ListedBranch) => titles.get(folder) ?? [],
  };
};

const listRows = (projects: readonly ProjectRow[]): readonly BranchGroup[] =>
  projects.length > 0 ? [{ name: 'Projects', items: [], projects }] : [];

const searchGroups = (
  { listed, headingOf, current, projects, rows, titlesOf }: ReturnType<typeof prepareGroups>,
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
    // Of two such names, the one with more of the words fits better.
    const best = isNamed ? wholeName + wordsOf(project.name).length : first && rankOf(first);

    return {
      rank: first === undefined || isCurrent(first) ? -1 : (best ?? 0),
      group: { name, project, about: project.folder, items: sorted.map(matched) },
    };
  });

  const sorted = groups.toSorted((one, other) => other.rank - one.rank || 0);

  const typed = wordsOf(query);

  const lowered = query.toLowerCase();

  const named = rows.filter(({ project }) => {
    const heading = headingOf(project).toLowerCase();

    // The whole name with a space asks for its branches.
    return !project.current && !lowered.startsWith(heading + ' ');
  });

  const isStarted = ({ project }: ProjectRow) => {
    const heading = headingOf(project).toLowerCase();

    return typed.every((word) => startsIn(heading, word));
  };

  const isInside = ({ project: { name } }: ProjectRow) =>
    typed.every((word) => name.toLowerCase().includes(word));

  const isWhole = ({ project }: ProjectRow) =>
    headingOf(project).toLowerCase() === lowered.trimEnd();

  // Another name can start with the whole name of the one whose branches are asked for.
  const isAsked = rows.some((row) => isWhole(row) && lowered !== lowered.trimEnd());

  const first = isAsked
    ? []
    : named
        .filter(isStarted)
        .toSorted((one, other) => Number(isWhole(other)) - Number(isWhole(one)));

  const isMatch = (row: ProjectRow) => isStarted(row) || isInside(row);

  // Letters inside a name are often there by chance, so those come after the branches.
  const last = named.filter((row) => !first.includes(row) && isMatch(row));

  return [...listRows(first), ...sorted.map(({ group }) => group), ...listRows(last)];
};

const browseGroups = (prepared: ReturnType<typeof prepareGroups>): readonly BranchGroup[] => {
  const { listed, headingOf, current, visited, opened, everything, work, rows } = prepared;
  const isAmongProjects = rows.length > 1;
  const isRelevant = new Set(listed.flatMap(({ relevant }) => relevant));

  const most = isAmongProjects ? mostRecentAmongProjects : mostRecent;

  // Among several projects, Enter goes back to the last review, however long ago that was.
  const left = everything.filter(({ folder }) => folder !== current);
  const [latest] = lastOpened(left, prepared.now, Infinity);
  const places = isAmongProjects && latest !== undefined ? [...opened, latest] : opened;

  const before = Array.from(new Set(places)).flatMap((folder) =>
    left.filter((branch) => branch.folder === folder),
  );

  // The one that the reader just left is always there and first, so that Enter goes back to it.
  // After a restart, only when it was opened says which one that is.
  const justLeft = isAmongProjects ? before[0] : undefined;

  const recent = before
    .filter(
      (branch) => visited.includes(branch.folder) || isRelevant.has(branch) || branch === justLeft,
    )
    .slice(0, most);

  const others = prepared.active.filter(
    ({ branch }) => branch.folder !== current && !recent.includes(branch),
  );

  const { here, away } = mostActive(work, others, prepared.away);
  const isActive = new Set(here.map(({ branch }) => branch));

  /** Among several projects, a row starts with the one that it leads to. */
  const drawIn = (repository: string | undefined, branch: ListedBranch, about?: string) => {
    const project = rows.find((row) => row.project.folder === repository)?.project;

    return isAmongProjects && project
      ? { branch, name: headingOf(project), note: about ?? branch.name }
      : { branch, ...(about !== undefined && { note: about }) };
  };

  const repositoryOf = (branch: ListedBranch) =>
    listed.find(({ branches }) => branches.includes(branch))?.repository;

  const last = {
    name: 'Recent',
    items: recent.map((branch) => drawIn(repositoryOf(branch), branch)),
  };

  const inT3 = {
    name: 'In T3',
    items: here.map(({ branch, repository, last: { title } }) => drawIn(repository, branch, title)),
    away,
  };

  const isAnyHere = recent.length > 0 || here.length > 0;

  if (isAmongProjects) {
    const all = { name: 'Projects', items: [], projects: rows };

    // Enter picks the first one, and must not check out a branch that is only on another computer.
    return isAnyHere ? [last, inT3, all] : [all, inT3];
  }

  const groups = listed.map(({ project, relevant }) => {
    // Many quiet ones that were opened would otherwise push out the ones to look at again.
    const first = [
      ...relevant.filter(({ folder }) => folder === current),
      ...relevant.filter(({ seen }) => seen?.isOutdated === true),
    ];

    const shown = Array.from(new Set([...first, ...relevant]))
      .filter((branch) => !recent.includes(branch) && !isActive.has(branch))
      .slice(0, mostListed);

    return {
      name: headingOf(project),
      project,
      about: project.folder,
      items: shown.map((branch) => ({ branch })),
    };
  });

  if (here.length > 0) {
    return [last, inT3, ...groups];
  }

  if (away.length === 0) {
    return [last, ...groups];
  }

  const isBare = [last, ...groups].every(({ items }) => items.length === 0);
  const own = everything.filter(({ folder }) => isBare && folder === current);
  const isSafe = !isBare || own.length > 0;

  return [
    { ...last, items: [...last.items, ...own.map((branch) => ({ branch }))] },
    ...groups,
    { ...inT3, away: isSafe ? away : [] },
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
const listAdding = <M>(openedProject: M, saysHow: boolean): PaletteGroup<M>['commands'] => {
  const hint = {
    label: nothingNew,
    name: nothingNew,
    icon: icons.info,
    disabled: true,
    message: openedProject,
  };

  const adding = {
    label: openProjectName,
    name: openProjectName,
    icon: icons.folderOpen,
    message: openedProject,
  };

  return [...(saysHow ? [hint] : []), adding];
};

/** Until the host answers, the open project has no folder to act on. */
const menuOf = (folder: string): { readonly menu?: ReturnType<typeof menuForProject> } =>
  folder === '' ? {} : { menu: menuForProject(folder) };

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
  const isAmongProjects = projects.length > 1 && words.length === 0;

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
      name: isAmongProjects ? headingOf(project) : name,
      note: isAmongProjects || project.current ? title : headingOf(project) + ' · ' + title,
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

  const repositoryOf = new Map(
    found.flatMap(({ repository, branches }) =>
      branches.map(({ folder }) => [folder, repository] as const),
    ),
  );

  const drawAway = (branches: readonly ActiveAway[]) =>
    listAway(branches, listing, place, rows, headingOf);

  const drawItem = ({ branch, words = [], name: shown, note }: BranchRow) => {
    const unviewed = leftIn.get(branch.folder);
    const { folder } = branch;
    const branchName = branch.isDetached ? undefined : branch.name;
    const repository = repositoryOf.get(folder) ?? '';
    const status = workOn(place.work, { repository, folder, name: branchName });
    const title = titleFor(titlesOf(branch), words);

    return {
      ...drawBranch(branch, { now, current: place.folder, words, title }),
      ...(shown !== undefined && { name: shown }),
      ...(note !== undefined && { note, keepsNote: true }),
      status,
      aside: unviewed === undefined ? '' : plural(unviewed, 'file') + ' left',
      message: rows.picked(branch.folder),
    };
  };

  const drawGroup = ({
    name,
    project,
    about = '',
    items,
    projects = [],
    away = [],
  }: BranchGroup): PaletteGroup<M> => {
    return {
      name,
      ...menuOf(about),
      ...(project && { picked: { message: rows.named(name), says: 'Show all its branches' } }),
      commands: [
        ...items.map(drawItem),
        ...drawAway(away),
        ...projects.map((row) => {
          const heading = headingOf(row.project);
          const message = row.last ? rows.picked(row.last.folder) : rows.named(heading);

          return drawProject(row, {
            heading,
            now,
            words: wordsOf(listing.query),
            menu: menuOf(row.project.folder).menu,
            message,
          });
        }),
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

  // Enter picks the first match, so a search that finds nothing must not end up here by chance.
  if (!searching && rows.openedProject !== undefined) {
    rendered.push({ name: '', commands: listAdding(rows.openedProject, saysHow) });
  }

  const open = place.projects.find(({ current }) => current);

  if (open && problem !== undefined && !isListed({ found, projects: place.projects })) {
    const command = {
      label: problem,
      name: problem,
      icon: icons.branch,
      disabled: true,
      message: rows.named(headingOf(open)),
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

/** What Enter picks when nobody moved through the list: a worktree, or the branches of a project. */
export const firstPick = (
  switcher: typeof Switcher.Type,
  place: Place,
): { readonly folder: string } | { readonly named: string } | undefined => {
  if (!isReady({ ...switcher, ...place })) {
    return undefined;
  }

  const { groups, headingOf } = orderedBranches(switcher, place);

  const first = groups.find(({ items, projects = [] }) => items.length > 0 || projects.length > 0);
  const branch = first?.items[0]?.branch;
  const row = first?.projects?.[0];
  const folder = branch?.folder ?? row?.last?.folder;

  if (folder !== undefined) {
    return { folder };
  }

  return row && { named: headingOf(row.project) };
};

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
    ? listGroups(state, state, { picked, pickedAway, named, openedProject })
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
    // Rows need the width while typing finds long names.
    inColumn: state.projects.length > 1 && query.trim() === '',
    typed,
    entered: waits,
    closed,
    back: undefined,
    rightClick,
    notice,
  });
};
