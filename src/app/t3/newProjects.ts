import type { Effect } from 'effect';

import { nameRepository } from '../../core/choices/repositories.ts';
import type { T3 } from '../../core/t3/t3.ts';
import type { NewProject } from '../../core/t3/work.ts';

type Found = Effect.Success<T3['find']>;
type Project = NonNullable<Found['projects']>[number];
type Thread = Found['threads'][number];

interface Known {
  readonly repository: string;
  readonly remotes: readonly string[];
}

const isKnown = ({ repository, remote }: Project, known: readonly Known[]) =>
  known.some((one) => {
    const isSame = remote !== undefined && one.remotes.includes(remote);

    return isSame || one.repository === repository;
  });

const threadsOf = ({ id, remote }: Project, threads: readonly Thread[]): NewProject['threads'] =>
  threads.flatMap(({ state, title, place: { folder, project, elsewhere } }) => {
    const here = project === id && folder !== undefined ? [{ state, title, folder }] : [];

    const away =
      elsewhere !== undefined && elsewhere.remote === remote
        ? [{ state, title, computer: elsewhere.computer }]
        : [];

    return [...here, ...away];
  });

/** Finds the projects of T3 that the reader can add, with the threads that work on them. */
export const findNewProjects = (
  projects: readonly Project[],
  threads: readonly Thread[],
  known: readonly Known[],
  home: string | undefined,
): readonly NewProject[] =>
  projects
    .filter((project) => !isKnown(project, known))
    .map((project) => ({
      name: project.name,
      folder: project.folder,
      path: nameRepository(project.folder, home).path,
      threads: threadsOf(project, threads),
    }));

/** The folders that the page may ask to open for these. */
export const foldersOf = (projects: readonly NewProject[]): readonly string[] =>
  projects.flatMap(({ folder, threads }) => [
    folder,
    ...threads.flatMap((thread) => thread.folder ?? []),
  ]);
