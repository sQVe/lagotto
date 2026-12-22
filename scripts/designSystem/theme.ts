import type { Container, Declaration } from 'postcss';
import { parse } from 'postcss';

import { themePath } from './names.ts';

export interface Scheme {
  readonly label: string;
  readonly colors: ReadonlyMap<string, string>;
}

const colorsIn = (container: Container) => {
  const colors = new Map<string, string>();

  container.each((node) => {
    if (node.type === 'rule') {
      node.each((declaration) => {
        if (declaration.type === 'decl' && declaration.prop.startsWith('--color-')) {
          colors.set(declaration.prop, declaration.value);
        }
      });
    }
  });

  return colors;
};

/** Reads the default colors of each theme, and each media query that changes them. */
export const schemes = (entries: readonly (readonly [string, string])[]): Scheme[] => {
  const found: Scheme[] = [];

  for (const [path, text] of entries) {
    if (!themePath.test(path)) {
      continue;
    }

    const root = parse(text, { from: path });

    found.push({ label: path, colors: colorsIn(root) });

    root.each((node) => {
      if (node.type === 'atrule') {
        found.push({ label: `${path} @${node.name} ${node.params}`, colors: colorsIn(node) });
      }
    });
  }

  return found;
};

const readable = ({ parent }: Declaration): boolean => {
  if (parent?.type !== 'rule' || !parent.toString().startsWith(':root {')) {
    return false;
  }

  const outer = parent.parent;

  if (outer?.type === 'atrule') {
    return outer.toString().startsWith('@media (prefers-color-scheme:');
  }

  return outer?.type === 'root';
};

const misplaced = (path: string, text: string): string[] => {
  const problems: string[] = [];

  parse(text, { from: path }).walkDecls((declaration) => {
    if (!readable(declaration)) {
      const line = String(declaration.source?.start?.line ?? 1);

      problems.push(
        `${path}:${line}: Move ${declaration.prop}. Set theme colors in :root, directly or in @media (prefers-color-scheme), so the checks can read them.`,
      );
    }
  });

  return problems;
};

export const themeProblems = (entries: readonly (readonly [string, string])[]): string[] => {
  const all = schemes(entries);
  const names = new Set(all.flatMap(({ colors }) => Array.from(colors.keys())));
  const problems: string[] = [];

  if (all.length === 0) {
    problems.push('src/kit/style/theme.css: Add the theme that holds every color.');
  }

  for (const [path, text] of entries) {
    if (themePath.test(path)) {
      problems.push(...misplaced(path, text));
    }
  }

  for (const { label, colors } of all) {
    for (const name of names) {
      if (!colors.has(name)) {
        problems.push(`${label}: Add ${name}. Every theme and color scheme defines every color.`);
      }
    }

    for (const [name, value] of colors) {
      if (!/^#[\da-f]{6}$/iu.test(value)) {
        problems.push(
          `${label}: Write ${name} as a six-digit hex color, so contrast can be checked.`,
        );
      }
    }
  }

  return problems;
};
