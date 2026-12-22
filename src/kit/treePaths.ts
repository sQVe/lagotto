interface Listed {
  path: string;
  group: string;
}

interface Folder {
  folders: Map<string, Folder>;
  files: number;
}

const newFolder = (): Folder => ({ folders: new Map(), files: 0 });

const segmentsOf = (path: string) => path.split('/').filter(Boolean);

const buildFolders = (files: readonly Listed[]) => {
  const root = newFolder();

  for (const { path, group } of files) {
    let folder = root;

    for (const segment of [group, ...segmentsOf(path).slice(0, -1)]) {
      const next = folder.folders.get(segment) ?? newFolder();

      folder.folders.set(segment, next);
      folder = next;
    }

    folder.files++;
  }

  return root;
};

const holdsOnlyOneFolder = ({ folders, files }: Folder) => files === 0 && folders.size === 1;

/**
 * Places each file under its group. Pierre can join folders that hold only one folder, but it would
 * also join a group heading to the folder below it, so they are joined here.
 */
export const treePaths = (files: readonly Listed[]): string[] => {
  const root = buildFolders(files);
  const taken = new Set<string>();

  const place = ({ path, group }: Listed) => {
    const segments = segmentsOf(path);
    const name = segments.pop() ?? path;
    const heading = root.folders.get(group);
    let folder = heading;
    let parent = group;

    for (const segment of segments) {
      const joined = folder !== heading && folder !== undefined && holdsOnlyOneFolder(folder);

      parent += (joined ? ' › ' : '/') + segment;
      folder = folder?.folders.get(segment);
    }

    if (folder?.folders.has(name) === true) {
      taken.add(parent + '/' + name);
    }

    return parent + '/' + name;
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
