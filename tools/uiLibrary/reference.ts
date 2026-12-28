/// <reference types="vite-plus/client" />
import theme from '../../src/kit/style/theme.css?raw';
import tokens from '../../src/kit/style/tokens.css?raw';

const text = 'Review the changes in main.ts';

/** How to show the tokens of one kind: the property that takes them, and what to write in it. */
const kinds = [
  { name: 'Colors', prefix: '--color-', property: 'background-color', source: theme, sample: '' },
  { name: 'Fonts', prefix: '--font-', property: 'font-family', source: tokens, sample: text },
  { name: 'Text sizes', prefix: '--text-', property: 'font-size', source: tokens, sample: text },
  { name: 'Spaces', prefix: '--space-', property: 'width', source: tokens, sample: '' },
  { name: 'Corners', prefix: '--radius-', property: 'border-radius', source: tokens, sample: '' },
] as const;

export const referenceNames: readonly string[] = kinds.map(({ name }) => name);

/** One line for each token, read from the style files, or nothing when there is no such page. */
export const drawReference = (page: string): readonly HTMLElement[] | undefined => {
  const kind = kinds.find(({ name }) => name === page);

  if (!kind) {
    return undefined;
  }

  const { prefix, property, source, sample } = kind;
  const defined = [...source.matchAll(/^\s*(?<name>--[\w-]+):/gmu)];
  const names = new Set(defined.map(({ groups }) => groups?.['name'] ?? ''));
  const styles = getComputedStyle(document.documentElement);

  return [...names]
    .filter((name) => name.startsWith(prefix))
    .map((name) => {
      const row = document.createElement('div');
      const swatch = document.createElement('span');
      const title = document.createElement('span');
      const value = document.createElement('span');

      row.className = 'libraryToken';
      swatch.className = 'librarySwatch';
      swatch.dataset['property'] = property;
      swatch.style.setProperty(property, `var(${name})`);
      swatch.textContent = sample;
      title.textContent = name;
      value.className = 'libraryNote';
      value.textContent = styles.getPropertyValue(name);
      row.append(swatch, title, value);

      return row;
    });
};
