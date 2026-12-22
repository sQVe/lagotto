export const themePath = /^src\/kit\/style\/theme\w*\.css$/u;
export const tokensPath = 'src/kit/style/tokens.css';
export const basePath = 'src/kit/style/base.css';
export const buttonPath = 'src/kit/button.ts';
export const diffThemePath = 'src/kit/diffTheme.ts';

const distance = (from: string, to: string): number => {
  let row = Array.from({ length: to.length + 1 }, (_, index) => index);

  for (const [i, left] of Array.from(from).entries()) {
    const next = [i + 1];

    for (const [j, right] of Array.from(to).entries()) {
      const insertion = (next[j] ?? 0) + 1;
      const deletion = (row[j + 1] ?? 0) + 1;
      const replacement = (row[j] ?? 0) + Number(left !== right);

      next.push(Math.min(insertion, deletion, replacement));
    }

    row = next;
  }

  return row.at(-1) ?? 0;
};

/** Names every unknown variable in a value with the closest known one. */
export const unknownNames = (value: string, names: ReadonlySet<string>): string[] => {
  const problems: string[] = [];

  for (const [, name = ''] of value.matchAll(/var\(\s*(--[\w-]+)/gu)) {
    const library = name.startsWith('--diffs-') || name.startsWith('--trees-');

    if (library || names.has(name)) {
      continue;
    }

    const [closest] = Array.from(names).toSorted((a, b) => distance(name, a) - distance(name, b));
    const suggestion = closest === undefined ? '' : ` Did you mean ${closest}?`;

    problems.push(`${name} does not exist.${suggestion}`);
  }

  return problems;
};
