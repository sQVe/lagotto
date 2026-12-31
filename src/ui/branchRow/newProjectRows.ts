import type { NewProject } from '../../core/t3/work.ts';
import { icons } from '../../kit/icons/icons.ts';
import type { PaletteGroup } from '../../kit/overlays/commandPalette.ts';
import { sayWork, workingFirst } from '../branchWork/branchWork.ts';
import { marksIn } from './branchRow.ts';

const has = (text: string, words: readonly string[]) => {
  const lowered = text.toLowerCase();

  return words.every((word) => lowered.includes(word));
};

/** The projects of T3 to add that the words find, by name or by what a thread is called. */
export const searchNewProjects = (
  projects: readonly NewProject[],
  words: readonly string[],
): readonly NewProject[] =>
  projects.filter(({ name, threads }) =>
    has([name, ...threads.map(({ title }) => title)].join(' '), words),
  );

/** The thread whose title has most of the words, or else the one that matters most. */
const threadFor = ({ threads }: NewProject, words: readonly string[]) => {
  const countIn = ({ title }: NewProject['threads'][number]) =>
    words.filter((word) => has(title, [word])).length;

  return workingFirst(threads).toSorted((one, other) => countIn(other) - countIn(one))[0];
};

/** The folder to open once the project is added: where its thread works, if that is here. */
export const folderToAdd = (project: NewProject, words: readonly string[]): string =>
  threadFor(project, words)?.folder ?? project.folder;

/** A project of T3 that is not in Lagotto yet. */
export const drawNewProject = <M>(
  project: NewProject,
  words: readonly string[],
  picked: (folder: string) => M,
): PaletteGroup<M>['commands'][number] => {
  const { name, folder, path } = project;
  const thread = threadFor(project, words);
  const isSearch = words.length > 0;
  const shown = isSearch ? 'Add ' + name : name;
  const parts = isSearch ? [path, thread?.title] : [thread?.title ?? path];
  const about = parts.filter((part) => part !== undefined).join(' · ');

  return {
    id: 'new\n' + folder,
    label: folder,
    name: shown,
    note: about,
    keepsNote: true,
    marks: { name: marksIn(shown, words), note: marksIn(about, words) },
    icon: icons.folder,
    status: thread && sayWork(thread.state, thread.computer),
    detail: isSearch ? undefined : 'Add',
    message: picked(folderToAdd(project, words)),
  };
};
