import { classify, isCodePath } from './fileGroups.ts';

interface Named {
  readonly path: string;
  readonly folder: string;
  readonly ending: string;
  readonly kind: 'code' | 'style' | 'test';
  /** The name that a file shares with its test and its style sheet. */
  readonly stem: string;
}

/** The files of a project by the name that they share with their test and their style sheet. */
export type NamedFiles = Map<string, Named[]>;

const testNames = [
  /^(?<stem>.+)[._-](?:tests?|spec)$/u,
  /^test_(?<stem>.+)$/u,
  /^(?<stem>.*[a-z\d])Tests?$/u,
];

const styleName = /\.(?:css|scss|sass|less)$/u;

const testFolder = /^(?:tests?|spec|__tests__)$/u;

/** Every file in this folder is a test, whatever its name. */
const onlyTests = /(?:^|\/)__tests__\//u;

/** More would push the changed files off the first screen. */
const mostRelated = 5;

const nameOf = (path: string): Named | undefined => {
  const start = path.lastIndexOf('/') + 1;
  const name = path.slice(start);
  const end = name.lastIndexOf('.');

  if (end <= 0) {
    return undefined;
  }

  const file = { path, folder: path.slice(0, start), ending: name.slice(end) };
  const whole = name.slice(0, end);

  if (styleName.test(name)) {
    return { ...file, kind: 'style', stem: whole.replace(/\.module$/u, '') };
  }

  const { group } = classify(path);

  if (group === 'tests') {
    const named = testNames.map((pattern) => pattern.exec(whole)?.groups?.['stem']).find(Boolean);
    const stem = named ?? (onlyTests.test(path) && isCodePath(path) ? whole : undefined);

    return stem === undefined ? undefined : { ...file, kind: 'test', stem };
  }

  return group === 'code' && isCodePath(path) ? { ...file, kind: 'code', stem: whole } : undefined;
};

/** Whether a folder for tests has the same folders in it as the code, such as `tests/app` for `src/app`. */
const mirrors = (tests: string, code: string) => {
  const parts = tests.split('/').filter((part) => part !== '');
  const wanted = parts.filter((part) => !testFolder.test(part));

  if (wanted.length === parts.length) {
    return false;
  }

  let found = 0;

  for (const part of code.split('/')) {
    if (part === wanted[found]) {
      found++;
    }
  }

  return found === wanted.length;
};

/** The code that a test is for. Nothing when several files in other folders fit equally well. */
const testedBy = (test: Named, named: readonly Named[]) => {
  const code = named.filter(({ kind }) => kind === 'code');
  const beside = code.filter(({ folder }) => folder === test.folder);

  const fitting =
    beside.length > 0 ? beside : code.filter((one) => mirrors(test.folder, one.folder));

  const alike = fitting.filter(({ ending }) => ending === test.ending);
  const closest = alike.length > 0 ? alike : fitting;

  return closest.length === 1 ? closest : [];
};

/** Adds some paths, so that a large project can be read in turns. */
export const addNames = (files: NamedFiles, paths: readonly string[]): void => {
  for (const path of paths) {
    const named = nameOf(path);

    if (named) {
      const alike = files.get(named.stem) ?? [];

      // Git lists a file twice that it stopped tracking and that is still on disk.
      if (!alike.some((other) => other.path === path)) {
        alike.push(named);
        files.set(named.stem, alike);
      }
    }
  }
};

/**
 * The files that belong to one by their name: its tests and then its style sheet, or the code of a
 * test or a style sheet.
 */
export const relatedTo = (path: string, files: NamedFiles): readonly string[] => {
  const own = nameOf(path);

  if (own === undefined) {
    return [];
  }

  const { folder, kind } = own;
  const alike = files.get(own.stem) ?? [];

  const besides = (wanted: Named['kind']) =>
    alike.filter((other) => other.kind === wanted && other.folder === folder);

  const isFor = (test: Named) => testedBy(test, alike).some((tested) => tested.path === path);

  const testsElsewhere = () =>
    alike.filter(
      (other) => other.kind === 'test' && other.folder !== folder && mirrors(other.folder, folder),
    );

  const related = {
    code: () => [...[...besides('test'), ...testsElsewhere()].filter(isFor), ...besides('style')],
    style: () => besides('code'),
    test: () => testedBy(own, alike),
  };

  return related[kind]()
    .slice(0, mostRelated)
    .map((other) => other.path);
};
