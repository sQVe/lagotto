interface Listed {
  path: string;
  /** The heading above the file. Without one, the file sits directly in the tree. */
  group?: string | undefined;
}

interface Folder {
  folders: Map<string, Folder>;
  files: number;
}

interface Placed {
  path: string;
  /** The folders that have no row, because this is the only file in them. */
  beside?: string;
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

// Pierre draws the end of a path as the name and keeps the focus by path. Characters without width
// number the files that would get the same path, because paths from Git never show them.
const digits = ['\u2060', '\u2061'];

const hiddenNumber = (count: number) =>
  Array.from(count.toString(2), (digit) => digits[Number(digit)]).join('');

const holdsOnlyOneFolder = ({ folders, files }: Folder) => files === 0 && folders.size === 1;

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

/**
 * Take files out of folders that hold no other file. Give every file of the review, also those that
 * the list leaves out, so that no file gets another path while others go.
 */
export const takeOutLone = (listed: readonly string[]): Placed[] => {
  // Git lists a new folder that is a separate checkout with a slash at the end.
  const paths = listed.map((path) => path.replace(/\/$/u, ''));
  const counts = countFiles(paths);
  const taken = new Map<string, number>();

  return paths.map((path) => {
    const folders = Array.from(path.matchAll(/\//gu), ({ index }) => path.slice(0, index + 1));
    const folder = folders.find((around) => counts.get(around) === 1);

    if (folder === undefined) {
      return { path };
    }

    const outside = folder.lastIndexOf('/', folder.length - 2) + 1;
    const start = path.lastIndexOf('/') + 1;
    const around = path.slice(0, outside);
    const name = path.slice(start);
    const count = (taken.get(around + name) ?? 0) + 1;

    taken.set(around + name, count);

    return { path: around + hiddenNumber(count) + name, beside: path.slice(outside, start - 1) };
  });
};

/**
 * Join folders here because Pierre would merge group headings into them too.
 * Keep one path per file in input order so the tree can pair them by position.
 */
export const treePaths = (files: readonly Listed[]): string[] => {
  const root = buildFolders(files);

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

    return join(parent, name);
  };

  const places = files.map(place);
  const folders = countFiles(places);
  const taken = new Set<string>();
  const isTaken = (path: string) => taken.has(path) || folders.has(path + '/');

  return places.map((start) => {
    let path = start;

    // Git can list one path twice, such as a file removed from the index but kept on disk.
    for (let copy = 2; isTaken(path); copy++) {
      path = start + ' (' + copy + ')';
    }

    taken.add(path);

    return path;
  });
};

/** The names of files without their folders. Files that share one also show the folders they need. */
export const shortNames = (paths: readonly string[]): string[] => {
  const names = paths.map((path) => ({ segments: segmentsOf(path), shown: 1 }));

  const nameOf = ({ segments, shown }: (typeof names)[number]) =>
    segments.slice(-shown).join(joiner);

  let shared = names;

  while (shared.length > 0) {
    const alike = Map.groupBy(shared, nameOf);

    shared = Array.from(alike.values())
      .filter(({ length }) => length > 1)
      .flat()
      .filter(({ segments, shown }) => shown < segments.length);

    for (const name of shared) {
      name.shown++;
    }
  }

  return names.map(nameOf);
};

/** The path in the repository of a folder below some headings in the tree. Both end in a slash. */
export const folderPath = (place: string, headings: number): string =>
  place.split('/').slice(headings).join('/').replaceAll(joiner, '/');

/** The folders that a row stands for, from the outside in. Folders that share a row are several. */
export const foldersIn = (row: string): string[] => {
  const start = row.lastIndexOf('/', row.length - 2) + 1;
  const around = row.slice(0, start).replaceAll(joiner, '/');
  const names = row.slice(start, -1).split(joiner);

  return names.map((_, index) => around + names.slice(0, index + 1).join('/') + '/');
};
