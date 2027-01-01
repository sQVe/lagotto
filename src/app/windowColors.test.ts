import { readFileSync } from 'node:fs';

import { expect, it } from '@effect/vitest';

import { windowColorsIn } from './windowColors.ts';

const theme = `
:root {
  --color-text-quiet: #000001;
  --color-text: #000002;
  --color-surface-sidebar: #000003;
  --color-surface: #000004;
}

@media (prefers-color-scheme: dark) {
  :root {
    --color-text: #100002;
    --color-surface-sidebar: #100003;
    --color-surface: #100004;
  }
}
`;

it('reads the colors of the light and the dark theme', () => {
  expect(windowColorsIn(theme, false)).toEqual({
    surface: '#000004',
    header: '#000003',
    text: '#000002',
  });

  expect(windowColorsIn(theme, true)).toEqual({
    surface: '#100004',
    header: '#100003',
    text: '#100002',
  });
});

it('names a color that the dark theme lacks instead of using the light one', () => {
  const light = theme.slice(0, theme.indexOf('@media'));

  expect(() => windowColorsIn(light, true)).toThrow('--color-surface for dark');
});

it.each([false, true])('finds every color in the theme of the app, dark: %s', (dark) => {
  const colors = windowColorsIn(readFileSync('src/kit/style/theme.css', 'utf8'), dark);

  expect(Object.values(colors)).toHaveLength(3);
});
