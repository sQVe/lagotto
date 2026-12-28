import { Schema } from 'effect';

/** Reviewers find fewer defects in files that come late, so code comes first. */
const readingOrder = ['code', 'tests', 'docs', 'config', 'assets', 'generated'] as const;

export const Group = Schema.Literals(readingOrder);

type Name = typeof Group.Type;

const generatedNames: readonly (readonly [RegExp, string])[] = [
  [
    /^(?:pnpm-lock\.yaml|package-lock\.json|npm-shrinkwrap\.json|bun\.lockb|go\.sum|Package\.resolved|.+\.lock)$/u,
    'lock file',
  ],
  [/\.min\.(?:js|mjs|css)$/u, 'minified file'],
  [/\.(?:js|mjs|cjs|css)\.map$/u, 'source map'],
  [
    /\.(?:generated|gen|g)\.[^.]+$|_generated\.|\.pb\.(?:go|cc|h)$|_pb2(?:_grpc)?\.pyi?$/u,
    'named as generated code',
  ],
];

const generatedFolder = /(?:^|\/)__generated__\//u;

const testFolder =
  /(?:^|\/)(?:tests?|e2e|testdata|fixtures|__(?:tests|mocks|fixtures|snapshots)__)\/|(?:^|\/)spec\/.+\.rb$/u;

const testName =
  /(?:^|[._-])(?:tests?|spec)\.[^.]+$|^test_.+\.py$|[a-z\d]Tests?\.(?:java|kt|cs|php|swift|scala)$|\.snap$/u;

const codeName =
  /\.(?:[cm]?[jt]sx?|vue|svelte|astro|py|rb|go|rs|java|kt|swift|c|h|cc|cpp|hpp|cs|php|scala|sh|sql|css|scss)$/u;

/** Whether a file has a name of code, whatever it is there for. */
export const isCodePath = (path: string): boolean => codeName.test(path.toLowerCase());

const docsFolder = /(?:^|\/)docs?\//u;

const docsName =
  /\.(?:md|mdx|markdown|mdown|rst|adoc|txt)$|^(?:README|CHANGELOG|LICENSE|COPYING|NOTICE|AUTHORS)$/u;

const configFolder = /(?:^|\/)\.[^/]+\//u;

const configName =
  /^\.|\.(?:json|jsonc|json5|ya?ml|toml|ini|cfg|conf|properties|xml|mod)$|\.config\.[^.]+$|^(?:Dockerfile|Makefile|Justfile|Gemfile|Procfile|CMakeLists\.txt|requirements.*\.txt)$/u;

const assetName =
  /\.(?:png|apng|jpe?g|jfif|jxl|gif|webp|avif|hei[cf]|bmp|tiff?|ico|icns|svg|mp4|m4v|mov|webm|mkv|avi|ogv|mp3|m4a|aac|wav|aiff?|ogg|oga|opus|flac|woff2?|ttf|ttc|otf|eot)$/iu;

const generatedReason = (path: string, name: string) => {
  if (generatedFolder.test(path)) {
    return 'named as generated code';
  }

  return generatedNames.find(([pattern]) => pattern.test(name))?.[1];
};

const isTest = (path: string, name: string) => {
  if (testFolder.test(path)) {
    return true;
  }

  const isDocsOrConfig = docsName.test(name) || configName.test(name);
  // `configName` matches every name that starts with a dot, such as `.pnpmfile.test.cjs`.
  const canBeTest = codeName.test(name) || !isDocsOrConfig;

  return canBeTest && testName.test(name);
};

/** `marked` is what the repository's own attributes say, when they say anything. */
export const classify = (path: string, marked?: boolean): { group: Name; reason?: string } => {
  const name = path.slice(path.lastIndexOf('/') + 1);

  if (marked === true) {
    return { group: 'generated', reason: 'marked as generated in .gitattributes' };
  }

  const reason = marked === false ? undefined : generatedReason(path, name);

  if (reason !== undefined) {
    return { group: 'generated', reason };
  }

  if (assetName.test(name)) {
    return { group: 'assets' };
  }

  if (isTest(path, name)) {
    return { group: 'tests' };
  }

  if (configName.test(name)) {
    return { group: 'config' };
  }

  if (docsName.test(name)) {
    return { group: 'docs' };
  }

  if (codeName.test(name)) {
    return { group: 'code' };
  }

  if (docsFolder.test(path)) {
    return { group: 'docs' };
  }

  return { group: configFolder.test(path) ? 'config' : 'code' };
};

const names = new Intl.Collator('en', { numeric: true });

const compareNames = (left: string, right: string) => {
  const order = names.compare(left, right);

  if (order !== 0 || left === right) {
    return order;
  }

  return left < right ? -1 : 1;
};

const comparePaths = (left: string, right: string) => {
  const first = left.split('/');
  const second = right.split('/');
  const shared = Math.min(first.length, second.length) - 1;
  const different = first.findIndex((segment, index) => segment !== second[index]);
  // One path can name a file where the other has a folder, so compare no deeper than both reach.
  const depth = different === -1 ? shared : Math.min(different, shared);
  const firstIsFile = depth === first.length - 1;
  const secondIsFile = depth === second.length - 1;

  if (firstIsFile !== secondIsFile) {
    return firstIsFile ? 1 : -1;
  }

  return compareNames(first[depth] ?? '', second[depth] ?? '');
};

/**
 * The grouped tree expects presorted paths in the same order as the diff pages.
 * Keep each folder together and put folders before files.
 */
export const byReadingOrder = (
  left: { path: string; group: Name },
  right: { path: string; group: Name },
): number =>
  left.group === right.group
    ? comparePaths(left.path, right.path)
    : readingOrder.indexOf(left.group) - readingOrder.indexOf(right.group);

export const folderOrder = (files: readonly { path: string }[]): number[] =>
  Array.from(files.entries())
    .toSorted(([, left], [, right]) => comparePaths(left.path, right.path))
    .map(([index]) => index);
