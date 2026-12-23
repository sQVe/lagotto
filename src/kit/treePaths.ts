interface Listed {
  path: string;
  /** The heading above the file. Without one, the file sits directly in the tree. */
  group?: string | undefined;
}

interface Folder {
  folders: Map<string, Folder>;
  files: number;
}

const newFolder = (): Folder => ({ folders: new Map(), files: 0 });

const segmentsOf = (path: string) => path.split('/').filter(Boolean);

const headingOf = (group: string | undefined) => (group === undefined ? [] : [group]);

const buildFolders = (files: readonly Listed[]) => {
  const root = newFolder();

  for (const { path, group } of files) {
    let folder = root;

    for (const segment of [...headingOf(group), ...segmentsOf(path).slice(0, -1)]) {
      const next = folder.folders.get(segment) ?? newFolder();

      folder.folders.set(segment, next);
      folder = next;
    }

    folder.files++;
  }

  return root;
};

const join = (parent: string, name: string) => (parent === '' ? name : parent + '/' + name);

// Pierre nests at every slash, so joined names use a division slash. The thin spaces keep it from
// touching the letters.
const joiner = '\u2009\u2215\u2009';

const holdsOnlyOneFolder = ({ folders, files }: Folder) => files === 0 && folders.size === 1;

/**
 * Places each file in the tree, under its group if it has one. Pierre can join folders that hold only one folder, but it would
 * also join a group heading to the folder below it, so they are joined here.
 */
export const treePaths = (files: readonly Listed[]): string[] => {
  const root = buildFolders(files);
  const taken = new Set<string>();

  const place = ({ path, group }: Listed) => {
    const segments = segmentsOf(path);
    const name = segments.pop() ?? path;
    const heading = group === undefined ? root : root.folders.get(group);
    let folder = heading;
    let parent = headingOf(group).join('');

    for (const segment of segments) {
      const joined = folder !== heading && folder !== undefined && holdsOnlyOneFolder(folder);

      parent = joined ? parent + joiner + segment : join(parent, segment);
      folder = folder?.folders.get(segment);
    }

    if (folder?.folders.has(name) === true) {
      taken.add(join(parent, name));
    }

    return join(parent, name);
  };

  return files.map((file) => {
    const start = place(file);
    let path = start;

    // Git can list one path twice, such as a file removed from the index but kept on disk.
    for (let copy = 2; taken.has(path); copy++) {
      path = start + ' (' + copy + ')';
    }

    taken.add(path);

    return path;
  });
};

/** The path in the repository of a folder in the tree. Both end in a slash. */
export const folderPath = (place: string, grouped: boolean): string => {
  const path = grouped ? place.slice(place.indexOf('/') + 1) : place;

  return path.replaceAll(joiner, '/');
};

/** The folders that a row stands for, from the outside in. Folders that share a row are several. */
export const foldersIn = (row: string): string[] => {
  const start = row.lastIndexOf('/', row.length - 2) + 1;
  const around = row.slice(0, start).replaceAll(joiner, '/');
  const names = row.slice(start, -1).split(joiner);

  return names.map((_, index) => around + names.slice(0, index + 1).join('/') + '/');
};

/** How many files each folder holds, at any depth. Folder paths end in a slash. */
export const countFiles = (paths: readonly string[]): Map<string, number> => {
  const counts = new Map<string, number>();

  for (const path of paths) {
    for (const { index } of path.matchAll(/\//gu)) {
      const folder = path.slice(0, index + 1);

      counts.set(folder, (counts.get(folder) ?? 0) + 1);
    }
  }

  return counts;
};
