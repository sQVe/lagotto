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
    ['.a { font: 13px serif; }', 'Replace 13px in font with a --text-* or --font-* token'],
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
    ['.a { --face: Arial; font-family: var(--face); }', '--face does not fit font-family'],
    ['.a { padding: var(--space-2, 7px); }', 'Replace 7px in padding with a --space-* token'],
    ['.a { --diffs-font-size: 17px; }', 'Replace 17px in --diffs-font-size with a --text-* token'],
    ['.a { --diffs-gap-block: 12px; }', 'Replace 12px in --diffs-gap-block with a --space-* token'],
    ['.a { --diffs-search-panel-padding: 7px; }', 'with a --space-* token'],
    ['.a { --diffs-search-icon-radius: 7px; }', 'with a --radius-* token'],
    ['.a { --diffs-header-font-family: Arial; }', 'with a --font-* token'],
    ['.a { --diffs-font-family: Arial; }', 'in --diffs-font-family with a --font-* token'],
    ['/* --space-11: 4px; */ .a { gap: var(--space-11); }', '--space-11 does not exist'],
    ['button:not(.button) { margin: 0; }', 'Style a class instead of button:not(.button)'],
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
    ["html.button.children('Save');", 'Use button or buttonElement'],
    ["const { button } = h; button.children('Save');", 'Use button or buttonElement'],
    ["h.path.attr('fill', 'red');", 'Replace red with a --color-* token'],
    ["const style = element.style; style.display = 'none';", 'Style a class instead'],
    ["const styles = element.style; styles.display = 'none';", 'Style a class instead'],
    ["const save = h.button; save.children('Save');", 'Use button or buttonElement'],
    ["const iconColor = 'red';", 'Replace red with a --color-* token'],
    ['element.style.top = pixels(-30);', 'Style a class instead'],
    ["import { FileDiff } from '@pierre/diffs'; options.unsafeCSS = text;", 'Use diffTheme'],
    ["import { FileDiff } from '@pierre/diffs'; options.theme = 'github-dark';", 'Use diffTheme'],
    ['element.style.height = pixels(30);', 'Style a class instead'],
    ["element.style.height = 30 + 'px';", 'Style a class instead'],
    ["const text = '1px solid #123456';", 'Replace #123456 with a --color-* token'],
    ["import 'open-props/style.css';", 'Remove open-props/style.css'],
    ["new FileDiff({ unsafeCSS: 'pre {}' });", 'Use diffTheme'],
    ["import { FileDiff } from '@pierre/diffs'; new FileDiff({ unsafeCSS });", 'Use diffTheme'],
    ["import { FileDiff } from '@pierre/diffs'; new FileDiff({ theme });", 'Use diffTheme'],
  ] as const)('code %s', ([text, message]) => {
    const problems = code(text).join('\n');

    expect(problems).toContain(message);
  });

  test.for([
    'tailwindcss',
    '@tailwindcss/vite',
    '@stylexjs/stylex',
    '@emotion/css',
    'sass',
    'bulma',
  ])('the styling library %s', (name) => {
    const manifest = JSON.stringify({ devDependencies: { [name]: '1.0.0' } });

    expect(added({ 'package.json': manifest })).toEqual([
      `package.json: Remove ${name}. Lagotto styles with plain CSS and design tokens.`,
    ]);
  });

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

  test.for([
    ':root { @media (prefers-contrast: more) { --color-text: #10151e; } }',
    '@media (prefers-contrast: more) { :root { --color-text: #10151e; } }',
    '[data-theme="night"] { --color-text: #10151e; }',
  ])('a theme with colors the checks would miss: %s', (text) => {
    const problems = added({ [themePath]: theme + text }).join('\n');

    expect(problems).toContain('Set theme colors in :root');
  });

  test('a color whose contrast cannot be checked', () => {
    const problems = replaceColor('--color-link', '--color-link: var(--color-text);').join('\n');

    expect(problems).toContain('Write --color-link as a six-digit hex color');
  });
});

describe('allows legitimate work', () => {
  test.for([
    'h.div.style({ height: rows * 38 + "px" }); element.style.top = offset;',
    'element.style.bottom = pixels(offset); element.style.maxHeight = pixels(space);',
    "element.style.height = 'auto';",
    "const label = 'Fix #1234'; const pattern = /#123/u;",
    "element.style.top = offset.toFixed(2) + 'px';",
    'refs.button.focus();',
    "const title = 'Merge pull request (#1234)'; const note = 'Closes: #123';",
    "const shape = row.style; if (shape === 'pre') { start(); }",
    'if (event.button === 0) { start(); }',
    'const settings = { theme };',
  ])('code %s', (text) => {
    expect(code(text)).toEqual([]);
  });

  test.for([
    '.a { font: 600 var(--text-code) var(--font-mono); }',
    '.a:not(.b) > span { margin: 0 auto; }',
    '.a { --diffs-gap-style: 1px solid var(--color-border); }',
    '.a { --diffs-min-number-column-width: 4ch; --diffs-gap-block: 0px; }',
    '.a { padding: calc(2 * var(--space-2)) 4%; }',
  ])('style %s', (text) => {
    expect(css(text)).toEqual([]);
  });
});

test('the diff theme takes its styles from a checked file', () => {
  const problems = added({
    'src/kit/diffTheme.ts':
      "const styles = 'pre {}'; export const diffTheme = { unsafeCSS: styles };",
  });

  expect(problems.join('\n')).toContain('Import the library styles from a .css file');
});

test('the diff theme cannot name a theme that ignores the tokens', () => {
  const problems = added({
    'src/kit/diffTheme.ts': "export const diffTheme = { theme: 'github-dark' };",
  });

  expect(problems.join('\n')).toContain('Use the theme this file registers');
});
