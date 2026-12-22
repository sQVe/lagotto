import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, test } from 'vitest';

import { designProblems } from '../scripts/designSystem/designSystem.ts';

const sources = readdirSync('src', { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && !entry.name.endsWith('.test.ts'))
  .map((entry) => join(entry.parentPath, entry.name))
  .filter((path) => /\.(?:ts|css|scss|sass|less|styl|pcss|html)$/u.test(path));

const project = Object.fromEntries(
  [...sources, 'index.html', 'package.json'].map((path) => [path, readFileSync(path, 'utf8')]),
);

const themePath = 'src/kit/style/theme.css';
const tokensPath = 'src/kit/style/tokens.css';
const theme = project[themePath] ?? '';

const foundation = { [themePath]: theme, [tokensPath]: project[tokensPath] ?? '' };

const added = (files: Readonly<Record<string, string>>) =>
  designProblems({ ...foundation, ...files });

const css = (text: string) => added({ 'src/ui/example.css': text });
const code = (text: string) => added({ 'src/ui/Example.ts': text });

const replaceColor = (name: string, value: string) =>
  added({ [themePath]: theme.replace(new RegExp(`${name}: #\\w+;`, 'u'), value) });

test('the project follows the design system', () => {
  expect(designProblems(project)).toEqual([]);
});

describe('rejects what goes around the design system', () => {
  test.for([
    ['.a { color: #ff0000; }', 'Replace #ff0000 with a --color-* token'],
    ['.a { border: 1px solid red; }', 'Replace red with a --color-* token'],
    ['.a { background: rgb(1 2 3); }', 'Replace rgb(1 2 3) with a --color-* token'],
    ['.a { --own: #123456; color: var(--own); }', 'Replace #123456 with a --color-* token'],
    ['.a { color: var(--color-missing, white); }', 'Replace white with a --color-* token'],
    ['.a { --color-own: #123456; }', 'Define --color-own in src/kit/style/theme.css'],
    ['.a { font-family: Arial; }', 'Replace Arial in font-family with a --font-* token'],
    ['.a { font: 13px serif; }', 'in font with a --font-* token'],
    ['.a { font-size: 15px; }', 'Replace 15px in font-size with a --text-* token'],
    ['.a { padding: 0 7px; }', 'Replace 7px in padding with a --space-* token'],
    ['.a { margin-left: calc(-1 * 3px); }', 'Replace 3px in margin-left with a --space-* token'],
    ['.a { gap: 1rem; }', 'Replace 1rem in gap with a --space-* token'],
    ['.a { border-radius: 5px; }', 'Replace 5px in border-radius with a --radius-* token'],
    ['.a { --own: 7px; gap: var(--own); }', 'Use a token in --own instead of 7px'],
    ['.a { gap: var(--radius-small); }', '--radius-small does not fit gap'],
    ['.a { color: var(--space-1); }', '--space-1 does not fit color'],
    ['.a { color: var(--color-txt); }', 'Did you mean --color-text?'],
    ['h2 { margin: 0; }', 'Style a class instead of h2'],
    ['[data-x] > span { margin: 0; }', 'Style a class instead of [data-x] > span'],
    ['.a { @apply flex; }', 'Remove @apply flex'],
    ["@import 'tailwindcss';", "Remove @import 'tailwindcss'"],
    ['.a { --size-line: 30px; }', 'Set --size-line from src/kit/rowHeights.ts'],
    ['.a { color: var(--color-border); }', 'List the backgrounds of --color-border'],
  ] as const)('style %s', ([text, message]) => {
    const problems = css(text).join('\n');

    expect(problems).toContain(message);
  });

  test.for([
    ["const color = '#ff0000';", 'Replace #ff0000 with a --color-* token'],
    ["context.fillStyle = 'red';", 'Replace red with a --color-* token'],
    ["const x = 'var(--color-txt)';", 'Did you mean --color-text?'],
    ['h.button.children("Save");', 'Use button or buttonElement'],
    ["document.createElement('button');", 'Use button or buttonElement'],
    ["h.div.attr('role', 'button');", 'Use button or buttonElement'],
    ["import { Button } from 'effect/ui/kit';", 'Use button or buttonElement'],
    ["h.div.style({ color: 'inherit' });", 'Style a class instead'],
    ["h.div.style({ height: '30px' });", 'Style a class instead'],
    ['h.div.style(shared);', 'Style a class instead'],
    ['element.style.margin = size;', 'Style a class instead'],
    ['element.style.cssText = text;', 'Style a class instead'],
    ["element.style.setProperty('--own', size);", 'Style a class instead'],
    ["h.div.attr('style', text);", 'Style a class instead'],
    ['Object.assign(element.style, shared);', 'Style a class instead'],
    ["document.createElement('style');", 'Put styles in a .css file'],
    ['sheet.insertRule(text);', 'Put styles in a .css file'],
    ["new FileDiff({ unsafeCSS: 'pre {}' });", 'Put the library styles in a .css file'],
    ["new FileDiff({ theme: 'github-dark' });", 'Use diffTheme'],
  ] as const)('code %s', ([text, message]) => {
    const problems = code(text).join('\n');

    expect(problems).toContain(message);
  });

  test.for(['tailwindcss', '@tailwindcss/vite', '@stylexjs/stylex', '@emotion/css', 'sass'])(
    'the styling library %s',
    (name) => {
      const manifest = JSON.stringify({ devDependencies: { [name]: '1.0.0' } });

      expect(added({ 'package.json': manifest })).toEqual([
        `package.json: Remove ${name}. Lagotto styles with plain CSS and design tokens.`,
      ]);
    },
  );

  test('styles in HTML and preprocessed styles', () => {
    expect(added({ 'index.html': '<p style="color: red">' })).toHaveLength(1);
    expect(added({ 'src/ui/example.scss': '' })).toHaveLength(1);
  });
});

describe('keeps themes complete and readable', () => {
  test('a theme that leaves out a color', () => {
    const problems = replaceColor('--color-link', '').join('\n');

    expect(problems).toContain('Add --color-link');
  });

  test('a color scheme that leaves out a color', () => {
    const dark = '@media (prefers-color-scheme: dark) { :root { --color-text: #ffffff; } }';
    const problems = added({ [themePath]: theme + dark }).join('\n');

    expect(problems).toContain('@media (prefers-color-scheme: dark): Add --color-link');
  });

  test('text that is hard to read', () => {
    expect(replaceColor('--color-syntax-comment', '--color-syntax-comment: #6a737d;')).toContain(
      `${themePath}: --color-syntax-comment on --color-code is 3.05:1. Text needs 4.5:1.`,
    );
  });

  test('a theme that sets anything but colors', () => {
    const problems = added({ [themePath]: theme + ':root { --space-1: 9px; }' }).join('\n');

    expect(problems).toContain('Move --space-1 out of the theme');
  });

  test('a color whose contrast cannot be checked', () => {
    const problems = replaceColor('--color-link', '--color-link: var(--color-text);').join('\n');

    expect(problems).toContain('Write --color-link as a six-digit hex color');
  });
});

test('allows calculated sizes and positions', () => {
  expect(code('h.div.style({ height: rows * 38 + "px" }); element.style.top = offset;')).toEqual(
    [],
  );
});
