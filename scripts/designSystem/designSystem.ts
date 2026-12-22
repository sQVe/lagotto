import { codeProblems } from './code.ts';
import { contrastProblems } from './contrast.ts';
import { dependencyProblems } from './dependencies.ts';
import { definedNames, styleProblems } from './styles.ts';
import { themeProblems } from './theme.ts';

/** Checks project files, keyed by their path from the repository root. */
export const designProblems = (files: Readonly<Record<string, string>>): string[] => {
  const entries = Object.entries(files);
  const names = definedNames(entries);
  const problems: string[] = [];

  for (const [path, text] of entries) {
    if (path === 'package.json') {
      problems.push(...dependencyProblems(text));
    } else if (path.endsWith('.css')) {
      problems.push(...styleProblems(path, text, names));
    } else if (path.endsWith('.ts')) {
      problems.push(...codeProblems(path, text, names));
    } else if (path.endsWith('.html')) {
      if (/<style\b|\sstyle\s*=/iu.test(text)) {
        problems.push(path + ': Put styles in a .css file, not in HTML.');
      }
    } else if (/\.(?:scss|sass|less|styl|pcss)$/u.test(path)) {
      problems.push(path + ': Write plain CSS. Lagotto uses no style preprocessor.');
    }
  }

  problems.push(...themeProblems(entries), ...contrastProblems(entries));

  return problems;
};
