const sources = ['.ts', '.tsx', '.d.ts', '.js', '.jsx'];

/** What a written ending can stand for, because TypeScript names the file that it will build. */
const endings = new Map([
  ['.js', ['.ts', '.tsx', '.d.ts', '.js', '.jsx']],
  ['.jsx', ['.tsx', '.d.ts', '.jsx']],
  ['.mjs', ['.mts', '.d.mts', '.mjs']],
  ['.cjs', ['.cts', '.d.cts', '.cjs']],
]);

const isRelative = (specifier: string): boolean => /^\.{1,2}(?:\/|$)/u.test(specifier);

/** Joins a path in the repository with a relative one, or answers nothing when it leaves it. */
const join = (path: string, specifier: string) => {
  const parts = path.split('/').slice(0, -1);

  for (const part of specifier.split('/')) {
    if (part === '..') {
      if (parts.pop() === undefined) {
        return undefined;
      }
    } else if (part !== '.' && part !== '') {
      parts.push(part);
    }
  }

  return parts.join('/');
};

/** Finds the file that a module names, or nothing when it is not in the repository. */
export const moduleFile = (
  path: string,
  specifier: string,
  exists: (path: string) => boolean,
): string | undefined => {
  const target = isRelative(specifier) ? join(path, specifier) : undefined;

  if (target === undefined) {
    return undefined;
  }

  const isFolder = /(?:^|\/)\.{0,2}$/u.test(specifier);
  const ending = /\.[cm]?jsx?$/u.exec(target)?.[0] ?? '';
  const stem = target.slice(0, target.length - ending.length);
  const written = endings.get(ending)?.map((source) => stem + source) ?? [];
  const added = sources.map((source) => target + source);
  const folder = target === '' ? '' : target + '/';
  const file = isFolder ? undefined : [...written, target, ...added].find(exists);

  // A package can choose an entry other than its index.
  if (file !== undefined || exists(folder + 'package.json')) {
    return file;
  }

  return sources.map((source) => folder + 'index' + source).find(exists);
};
