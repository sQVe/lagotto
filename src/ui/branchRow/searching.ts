import type { ListedBranch, Repository } from '../../core/review.ts';
import type { NewProject } from '../../core/t3/work.ts';
import { lastName, wordsOf } from './branchRow.ts';
import { searchNewProjects } from './newProjectRows.ts';
import type { ProjectRow } from './projectRows.ts';

type Project = typeof Repository.Type;

/** All branches that the words find, those that matter first. */
export const searchBranches = (
  branches: readonly ListedBranch[],
  relevant: readonly ListedBranch[],
  words: readonly string[],
  /** What T3 calls the threads on a branch. */
  titlesOf: (branch: ListedBranch) => readonly string[],
): readonly ListedBranch[] => {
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
export const startsIn = (text: string, word: string): boolean =>
  text
    .split(word)
    .slice(0, -1)
    .some((before) => !/[\p{L}\p{N}]$/u.test(before));

/** What a branch itself is called. The name of its project in that of its folder says nothing. */
export const textOf = (
  { name: project }: Project,
  { name, folder }: ListedBranch,
  titles: readonly string[],
): string => [name, lastName(folder).replace(project, ''), ...titles].join(' ').toLowerCase();

/** How well words fit. Letters inside a word are often there by chance, as "go" in "logout". */
export const fitOf = (text: string, words: readonly string[]): number =>
  words.reduce((fit, word) => fit + Number(text.includes(word)) + Number(startsIn(text, word)), 0);

/** The projects that a search finds: those to put before the branches that it finds, and after. */
export const matchProjects = (
  rows: readonly ProjectRow[],
  newProjects: readonly NewProject[],
  query: string,
  headingOf: (project: Project) => string,
): {
  /** One to add that is named whole, before what only has a longer name. */
  readonly wanted: readonly NewProject[];
  readonly first: readonly ProjectRow[];
  readonly last: readonly ProjectRow[];
  readonly others: readonly NewProject[];
} => {
  const words = wordsOf(query);
  const lowered = query.toLowerCase();
  const whole = lowered.trim();

  const isStarted = ({ project }: ProjectRow) => {
    const heading = headingOf(project).toLowerCase();

    return words.every((word) => startsIn(heading, word));
  };

  const isInside = ({ project: { name } }: ProjectRow) =>
    words.every((word) => name.toLowerCase().includes(word));

  const isWhole = ({ project }: ProjectRow) => headingOf(project).toLowerCase() === whole;
  const isMatch = (row: ProjectRow) => isStarted(row) || isInside(row);

  // The whole name with a space asks for its branches.
  const named = rows.filter(({ project }) => {
    const heading = headingOf(project).toLowerCase();

    return !project.current && !lowered.startsWith(heading + ' ');
  });

  // Another name can start with the whole name of the one whose branches are asked for.
  const isAsked = lowered.endsWith(' ') && rows.some(isWhole);

  const first = isAsked
    ? []
    : named
        .filter(isStarted)
        .toSorted((one, other) => Number(isWhole(other)) - Number(isWhole(one)));

  const isHere = rows.some(isWhole);
  const added = searchNewProjects(newProjects, words);
  const wanted = added.filter(({ name }) => !isHere && name.toLowerCase() === whole);

  return {
    wanted,
    first,
    // Letters inside a name are often there by chance, so those come after the branches.
    last: named.filter((row) => !first.includes(row) && isMatch(row)),
    others: added.filter((project) => !wanted.includes(project)),
  };
};
