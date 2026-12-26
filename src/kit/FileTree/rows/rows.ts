import { preparePresortedFileTreeInput } from '@pierre/trees';

import type { Files, Folds, Section, View } from '../model.ts';
import { countFiles, foldersIn, takeOutLone, treePaths } from '../paths.ts';

/** The rows of the tree, which it names by their paths. */
export interface Rows {
  /** The file of each row that is not a folder. */
  readonly indices: ReadonlyMap<string, number>;
  readonly pathOf: ReadonlyMap<number, string>;
  /** The rows of files that do not show their exact path. */
  readonly inexact: readonly string[];
  /** The folders of files that have no row for them. */
  readonly beside: ReadonlyMap<string, string>;
  /** How many files each folder holds. */
  readonly counts: ReturnType<typeof countFiles>;
  readonly input: ReturnType<typeof preparePresortedFileTreeInput>;
  readonly top: string;
}

/** The row at the top of the tree: the first folder, or a file outside any. */
export const topRow = (first: string): string => {
  const end = first.indexOf('/');

  return end === -1 ? first : first.slice(0, end + 1);
};

/** Where each file of the review goes below its heading. */
const placeAll = (files: Files, grouped: boolean) => {
  const kinds = Map.groupBy(files.entries(), ([, { group }]) => (grouped ? group : ''));
  const places = new Map<number, ReturnType<typeof takeOutLone>[number]>();

  for (const inside of kinds.values()) {
    const placed = takeOutLone(inside.map(([, { path, shownPath = path }]) => shownPath));

    for (const [position, place] of placed.entries()) {
      places.set(inside[position]?.[0] ?? -1, place);
    }
  }

  return places;
};

const placeSection = (
  { files, names }: { readonly files: Files; readonly names: readonly string[] },
  { name, files: listed, flat }: Section,
  grouped: boolean,
): { path: string; group: string; beside?: string | undefined }[] => {
  if (flat) {
    return listed.flatMap((index) => {
      const path = names[index];

      return path === undefined ? [] : { path, group: name };
    });
  }

  const places = placeAll(files, grouped);

  return listed.flatMap((index) => {
    const file = files[index];
    const place = places.get(index);

    if (file === undefined || place === undefined) {
      return [];
    }

    const heading = grouped ? name + '/' + file.group : name;

    return { path: place.path, beside: place.beside, group: heading };
  });
};

/** How many headings are above the folders of a section. */
export const headingsAbove = (grouped: boolean): number => (grouped ? 2 : 1);

export const list = (
  named: Parameters<typeof placeSection>[0],
  { grouped, sections }: View,
): Rows => {
  const listed = sections.flatMap((section) => section.files);
  const placed = sections.flatMap((section) => placeSection(named, section, grouped));
  const paths = treePaths(placed);
  const indices = new Map<string, number>();
  const pathOf = new Map<number, string>();
  const beside = new Map<string, string>();

  for (const [row, path] of paths.entries()) {
    const index = listed[row] ?? -1;

    indices.set(path, index);
    pathOf.set(index, path);

    const folder = placed[row]?.beside;

    if (folder !== undefined) {
      beside.set(path, folder);
    }
  }

  const inexact = paths.filter((_, row) => named.files[listed[row] ?? -1]?.shownPath !== undefined);
  const input = preparePresortedFileTreeInput(paths);
  const top = topRow(paths[0] ?? '');

  return { indices, pathOf, inexact, beside, counts: countFiles(paths), input, top };
};

export const depthOf = (folder: string): number => folder.split('/').length - 1;

/** Folders can start or stop sharing a row, so a row is closed when any folder in it is. */
export const isClosed = (row: string, closed: ReadonlySet<string>): boolean =>
  foldersIn(row).some((folder) => closed.has(folder));

/** The folders that a tree can close. The headings stay, so the first folders of each show. */
export const foldable = (folders: Iterable<string>, headings: number): string[] =>
  Array.from(folders).filter((folder) => depthOf(folder) > headings);

export const sectionAt = (path: string): string => path.slice(0, path.indexOf('/'));

export const headingOf = ({ name }: Section): string => name + '/';

/** A folder inside a closed folder doesn't count as open. */
export const describeFolders = (
  rows: Iterable<string>,
  closed: ReadonlySet<string>,
  headings: number,
): Folds => {
  const listed = Array.from(rows);

  // A folder that shows as open has an open one around it, so the first ones tell.
  const open = listed.some((row) => {
    const above = Array.from(row.matchAll(/\//gu), ({ index }) => row.slice(0, index + 1));
    const isOpen = [row, ...above.slice(0, headings)].every((folder) => !isClosed(folder, closed));

    return depthOf(row) === headings + 1 && isOpen;
  });

  return { open, closed: listed.some((row) => isClosed(row, closed)) };
};

/** Whether files only moved from one section to another. */
export const hasOnlyMoved = (one: View, other: View): boolean => {
  const before = one.sections.flatMap(({ files }) => files);
  const after = new Set(other.sections.flatMap(({ files }) => files));
  const isAlike = one.sections.every(({ folded }, row) => folded === other.sections[row]?.folded);

  return isAlike && before.length === after.size && before.every((index) => after.has(index));
};
