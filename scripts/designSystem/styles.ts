import type { Declaration, Rule } from 'postcss';
import { parse } from 'postcss';

import { valueColor } from './colors.ts';
import { basePath, themePath, tokensPath, unknownNames } from './names.ts';

interface Family {
  readonly property: RegExp;
  readonly tokens: readonly string[];
  readonly plain: RegExp;
}

const families: readonly Family[] = [
  { property: /^font-family$/u, tokens: ['--font-'], plain: /^inherit$/u },
  { property: /^font-size$/u, tokens: ['--text-'], plain: /^inherit$/u },
  {
    property: /^font$/u,
    tokens: ['--text-', '--font-'],
    plain: /^(?:inherit|normal|italic|bold|\d+(?:\.\d+)?)$/u,
  },
  {
    property: /^(?:margin|padding|(?:row-|column-)?gap)/u,
    tokens: ['--space-'],
    plain: /^(?:0(?:px)?|auto|inherit|-?\d+(?:\.\d+)?%?|-?1lh)$/u,
  },
  {
    property: /^(?:border-(?:\w+-)*)?radius$/u,
    tokens: ['--radius-'],
    plain: /^(?:0|inherit|\d+%)$/u,
  },
];

const namespaces = /^--(?:color|font|text|space|radius)-/u;

const colorProperty =
  /color|background|border|outline|shadow|fill|stroke|decoration|caret|filter|^--/u;

const library = /^--(?:diffs|trees)-/u;

/** Collects variables from styles, and the ones code sets on an element. */
export const definedNames = (entries: readonly (readonly [string, string])[]): Set<string> => {
  const names = new Set<string>();

  for (const [path, text] of entries) {
    if (path.endsWith('.css')) {
      parse(text, { from: path }).walkDecls(/^--/u, ({ prop }) => {
        names.add(prop);
      });
    } else {
      for (const [, name = ''] of text.matchAll(/['"](--size-[\w-]+)['"]/gu)) {
        names.add(name);
      }
    }
  }

  return names;
};

/** The CSS property that a library variable such as `--diffs-header-font-family` stands for. */
const libraryPart =
  /(?:font-family|font-size|(?:margin|padding|gap)(?:-(?:block|inline|x|y))?|(?<=-)radius)(?=-override$|$)/u;

const words = (value: string) =>
  value
    .replaceAll(/var\(\s*--[\w-]+/gu, ' ')
    .replaceAll(/\b(?:calc|clamp|min|max)\(|[()*,/+]|\s-\s/gu, ' ')
    .split(/\s+/u)
    .filter(Boolean);

const familyProblems = ({ prop, value }: Declaration): string[] => {
  const styled = library.test(prop) ? (libraryPart.exec(prop)?.[0] ?? '') : prop;
  const family = families.find(({ property }) => property.test(styled));

  if (!family) {
    return [];
  }

  const problems: string[] = [];
  const wanted = family.tokens.map((token) => token + '*').join(' or ');
  const raw = words(value).find((word) => !family.plain.test(word));

  if (raw !== undefined) {
    problems.push(`Replace ${raw} in ${prop} with a ${wanted} token from ${tokensPath}.`);
  }

  for (const [, name = ''] of value.matchAll(/var\(\s*(--[\w-]+)/gu)) {
    if (!family.tokens.some((token) => name.startsWith(token))) {
      problems.push(`${name} does not fit ${prop}. Use a ${wanted} token.`);
    }
  }

  return problems;
};

const definitionProblems = (path: string, { prop, value }: Declaration): string[] => {
  if (prop.startsWith('--size-')) {
    return [`Set ${prop} from src/kit/rowHeights.ts. Styles cannot change row heights.`];
  }

  if (themePath.test(path)) {
    return prop.startsWith('--color-')
      ? []
      : [`Move ${prop} out of the theme. It holds only colors.`];
  }

  if (path === tokensPath && !prop.startsWith('--color-')) {
    return [];
  }

  if (namespaces.test(prop)) {
    const home = prop.startsWith('--color-') ? 'src/kit/style/theme.css' : tokensPath;

    return [`Define ${prop} in ${home}.`];
  }

  const measured = /\d(?:px|r?em|ch|pt|vw|vh)\b/u.test(value);

  return measured && !library.test(prop) ? [`Use a token in ${prop} instead of ${value}.`] : [];
};

const colorProblems = ({ prop, value }: Declaration): string[] => {
  const problems: string[] = [];
  const color = colorProperty.test(prop) ? valueColor(value) : undefined;
  const painted = /^(?:color|background(?:-color)?)$/u.test(prop);
  const name = painted ? (/var\((--[\w-]+)/u.exec(value)?.[1] ?? '') : '';

  if (color !== undefined) {
    problems.push(`Replace ${color} with a --color-* token from src/kit/style/theme.css.`);
  }

  if (namespaces.test(name) && !name.startsWith('--color-')) {
    problems.push(`${name} does not fit ${prop}. Use a --color-* token.`);
  }

  return problems;
};

const declarationProblems = (
  path: string,
  declaration: Declaration,
  names: ReadonlySet<string>,
): string[] => {
  const { prop, value } = declaration;
  const problems = unknownNames(value, names);
  const inTheme = themePath.test(path);

  if (prop.startsWith('--')) {
    problems.push(...definitionProblems(path, declaration));
  } else if (inTheme && prop !== 'color-scheme') {
    problems.push(`Move ${prop} out of the theme. It holds only colors.`);
  }

  if (!inTheme) {
    problems.push(...colorProblems(declaration));
  }

  if (path !== tokensPath) {
    problems.push(...familyProblems(declaration));
  }

  return problems;
};

const plainSelector = (selector: string) =>
  selector
    .replaceAll(/\[[^\]]*\]|"[^"]*"|'[^']*'/gu, '')
    .replaceAll(/:(?:nth-[\w-]+|lang|dir)\([^)]*\)|::highlight\([^)]*\)/gu, '')
    .replaceAll(/::?[\w-]+/gu, '');

const scoped = (rule: Rule): boolean => {
  const parent = rule.parent;

  if (parent?.type === 'rule') {
    return parent.toString().includes('.') && rule.selectors.every((item) => item.includes('&'));
  }

  return false;
};

const selectorProblems = (rule: Rule): string[] => {
  const parent = rule.parent;
  const keyframes = parent?.type === 'atrule' && 'name' in parent && parent.name === 'keyframes';

  if (keyframes || scoped(rule)) {
    return [];
  }

  const bare = rule.selectors.find((selector) => {
    const plain = plainSelector(selector.replaceAll(/:(?:not|has)\([^)]*\)/gu, ''));

    return !plain.includes('.') && /(?:^|[\s>+~,(])(?:[a-z]|\*)/iu.test(plain);
  });

  return bare === undefined
    ? []
    : [`Style a class instead of ${bare}. Only ${basePath} styles bare tags.`];
};

export const styleProblems = (path: string, text: string, names: ReadonlySet<string>): string[] => {
  const problems: string[] = [];

  parse(text, { from: path }).walk((node) => {
    const found: string[] = [];

    if (node.type === 'decl') {
      found.push(...declarationProblems(path, node, names));
    }

    if (node.type === 'rule' && path !== basePath) {
      found.push(...selectorProblems(node));
    }

    if (node.type === 'atrule') {
      const tailwind = /^(?:apply|tailwind|theme|utility|variant|config|plugin)$/u.test(node.name);
      const outside = node.name === 'import' && !/^(?:url\()?['"]\.{1,2}\//u.test(node.params);

      if (tailwind || outside) {
        found.push(`Remove @${node.name} ${node.params}. Lagotto styles with its own plain CSS.`);
      }
    }

    const line = String(node.source?.start?.line ?? 1);

    problems.push(...found.map((problem) => `${path}:${line}: ${problem}`));
  });

  return problems;
};
