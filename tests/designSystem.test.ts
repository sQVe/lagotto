import { globSync, readFileSync } from 'node:fs';

import { AtRule, parse, Rule } from 'postcss';
import stylelint from 'stylelint';
import { describe, expect, test } from 'vitest';

import { themeProblems } from '../scripts/themeProblems.ts';
import { SyntaxTheme } from '../src/core/choices/choices.ts';

// Lets Vitest's `--changed` see files this test reads without importing them.
import.meta.glob(['../src/**/*.css', '../stylelint.config.ts'], { query: '?raw' });

const theme = readFileSync('src/kit/style/theme.css', 'utf8');

const replaceColor = (name: string, value: string) => {
  const changed = theme.replace(new RegExp(`${name}: #\\w+;`, 'u'), value);
  const problems = themeProblems(changed);

  return problems.join('\n');
};

const brokenRules = async (code: string, codeFilename = 'src/ui/example.css') => {
  const { results } = await stylelint.lint({ code, codeFilename });

  const warnings = results.flatMap((result) => result.warnings);

  return warnings.map(({ rule }) => rule);
};

describe('themes', () => {
  test.for(globSync('src/kit/style/theme*.css'))('%s is complete and readable', (path) => {
    const text = readFileSync(path, 'utf8');

    expect(themeProblems(text)).toEqual([]);
  });

  test('the theme is light, and dark only when the system is', () => {
    const [light = '', dark = '', ...rest] = theme.split('@media (prefers-color-scheme: dark) {');

    expect(light).toContain('color-scheme: light dark;');
    expect(light).toContain('--color-surface: #fcfbf7;');
    expect(light).not.toContain('@media');
    expect(dark).toContain('--color-surface: #1c1a17;');
    expect(rest).toEqual([]);
  });

  test.for(SyntaxTheme.literals.filter((name) => name !== 'lagotto'))(
    'the syntax theme %s has a light and a dark version',
    (name) => {
      const schemes: string[] = [];

      parse(theme).walkRules(`[data-syntax='${name}']`, ({ parent }) => {
        const scheme = parent instanceof AtRule ? parent.params : 'light';

        schemes.push(scheme);
      });

      expect(schemes).toEqual(['light', '(prefers-color-scheme: dark)']);
    },
  );

  test('a syntax theme that changes more than the text of code is reported', () => {
    const problems = themeProblems(theme + "[data-syntax='new'] { --color-surface: #ffffff; }");

    expect(problems.join('\n')).toContain('Leave --color-surface out.');
  });

  test('a syntax theme that is hard to read is reported', () => {
    const problems = themeProblems(theme.replace('#b51e28', '#cf222e'));

    expect(problems).toContain(
      '--color-syntax-keyword on --color-code-removed-word is 4.21:1. Text needs 4.5:1.',
    );
  });

  test('a syntax theme is held against its own color scheme, wherever it stands', () => {
    const [light = ''] = /\[data-syntax='github'\] \{[^}]*\}/u.exec(theme) ?? [];

    expect(light).toContain('#1f2328');
    expect(themeProblems(theme.replace(light, '') + light)).toEqual([]);
  });

  test('a syntax theme in a color scheme without a window is reported', () => {
    const [light = '', dark = ''] = theme.split('@media (prefers-color-scheme: dark)');
    const withoutWindow = dark.replace(/:root \{[^}]*\}/u, '');

    expect(withoutWindow).not.toBe(dark);

    expect(themeProblems(light + '@media (prefers-color-scheme: dark)' + withoutWindow)).toContain(
      'Add the colors of the window in the color scheme of each syntax theme.',
    );
  });

  test('a missing color is reported', () => {
    expect(replaceColor('--color-link', '')).toContain('Add --color-link');
  });

  test.for([
    '@media (prefers-color-scheme: light) { :root { --color-text: #000000; } }',
    ':root { @media (prefers-color-scheme: light) { --color-text: #000000; } }',
  ])('a color scheme that leaves out a color is reported: %s', (scheme) => {
    const problems = themeProblems(theme + scheme);

    expect(problems.join('\n')).toContain('Add --color-link');
  });

  test('text that is hard to read is reported', () => {
    expect(replaceColor('--color-syntax-comment', '--color-syntax-comment: #82828b;')).toContain(
      '--color-syntax-comment on --color-code is 3.68:1. Text needs 4.5:1.',
    );
  });

  test('a color without listed backgrounds is reported', () => {
    const problems = replaceColor('--color-link', '--color-link: #8cbfff; --color-new: #ffffff;');

    expect(problems).toContain('List --color-new');
  });

  test('a color whose contrast cannot be checked is reported', () => {
    expect(replaceColor('--color-link', '--color-link: var(--color-text);')).toContain(
      'Write --color-link as a six-digit hex color',
    );
  });
});

describe('styles', () => {
  test.for([
    ['.a { color: #ff0000; }', 'color-no-hex'],
    ['.a { border: 1px solid red; }', 'color-named'],
    ['.a { background: rgb(1 2 3); }', 'function-disallowed-list'],
    ['.a { color: var(--color-txt); }', 'no-unknown-custom-properties'],
    ['.a { font-size: 15px; }', 'declaration-property-value-allowed-list'],
    ['.a { font-size: large; }', 'declaration-property-value-allowed-list'],
    ['.a { font: 13px serif; }', 'declaration-property-value-allowed-list'],
    ['.a { font: 600 var(--text-code) Arial; }', 'declaration-property-value-allowed-list'],
    ['.a { padding: 0 7px; }', 'declaration-property-unit-allowed-list'],
    ['.a { margin-left: calc(-1 * 3px); }', 'declaration-property-unit-allowed-list'],
    ['.a { border-radius: 5px; }', 'declaration-property-unit-allowed-list'],
    ['.a { font-family: Arial; }', 'declaration-property-value-allowed-list'],
    ['.a { gap: var(--radius-small); }', 'declaration-property-custom-property-allowed-list'],
    ['.a { color: var(--space-1); }', 'declaration-property-custom-property-allowed-list'],
    ['.a { background: var(--space-1); }', 'declaration-property-custom-property-allowed-list'],
    [
      '.a { border: 1px solid var(--radius-small); }',
      'declaration-property-custom-property-allowed-list',
    ],
    ['.a { --color-own: inherit; }', 'property-disallowed-list'],
    ['.a { --size-line: 30px; }', 'property-disallowed-list'],
    ['h2 { margin: 0; }', 'selector-disallowed-list'],
    ['.a {\n  margin: 0;\n}\n.b {\n  margin: 0;\n}', 'rule-empty-line-before'],
    ['.a { & .b { &:hover { margin: 0; } } }', 'max-nesting-depth'],
    ['.a, h2 { margin: 0; }', 'selector-disallowed-list'],
    ['@tailwind base;', 'at-rule-no-unknown'],
  ] as const)('%s breaks a rule', async ([code, rule]) => {
    expect(await brokenRules(code)).toContain(rule);
  });

  test.for([
    ['src/kit/overlays/commandPalette.css', '.paletteItem[data-highlighted]'],
    ['src/kit/overlays/menu.css', '.menuItem[data-highlighted]'],
    ['src/ui/filterMenu.css', '.filterOption:focus-visible'],
  ] as const)('%s outlines %s in high contrast mode', ([path, row]) => {
    const outlines: string[] = [];

    parse(readFileSync(path, 'utf8')).walkAtRules('media', (media) => {
      if (media.params !== '(forced-colors: active)') {
        return;
      }

      media.walkDecls('outline', ({ parent, value }) => {
        if (parent instanceof Rule && parent.selector === row) {
          outlines.push(value);
        }
      });
    });

    expect(outlines).toEqual(['2px solid var(--color-focus)']);
  });

  test('a theme sets only colors', async () => {
    const broken = await brokenRules(':root { --space-1: 9px; }', 'src/kit/style/theme.css');

    expect(broken).toEqual(['property-allowed-list']);
  });

  test.for([
    '.a { font: 600 var(--text-code) var(--font-mono); }',
    '.a:not(.b) > span { margin: 0 auto; }',
    '@keyframes spin { from { opacity: 0; } to { opacity: 1; } }',
    '.a { --own: var(--color-text); color: var(--own); }',
    '.a { padding: calc(2 * var(--space-2)) 4%; }',
    '.a { border: 1px solid var(--color-border); width: 32px; }',
  ])('%s is allowed', async (code) => {
    expect(await brokenRules(code)).toEqual([]);
  });

  test.for(['pre', 'table'])('no line of a %s in a preview has a scroll bar', (block) => {
    const bars: string[] = [];

    parse(readFileSync('src/ui/DiffView/prose/prose.css', 'utf8')).walkDecls(
      'overflow',
      ({ parent, value }) => {
        if (!(parent instanceof Rule) || !parent.selector.includes(`='${block}'`)) {
          return;
        }

        const width = parent.nodes.find(
          (node) => node.type === 'decl' && node.prop === 'scrollbar-width',
        );

        bars.push(value + ' ' + String(width));
      },
    );

    expect(bars).toEqual(['auto scrollbar-width: none']);
  });
});
