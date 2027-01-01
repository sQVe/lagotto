import { parse, Rule } from 'postcss';
import type { Declaration } from 'postcss';

type Block = Declaration['parent'];

const minimum = 4.5;

const windows = ['surface', 'surface-raised', 'surface-panel', 'surface-sidebar', 'surface-sunken'];
const documents = ['document', 'document-added', 'document-removed'];

const code = [
  'code',
  'code-added',
  'code-added-word',
  'code-added-current',
  'code-added-current-word',
  'code-removed',
  'code-removed-word',
  'code-removed-current',
  'code-removed-current-word',
  'code-moved',
  'code-moved-other',
  'surface-inset',
  'selection-line',
];

/** The backgrounds each text color appears on. */
const pairs: Readonly<Record<string, readonly string[]>> = {
  text: [
    ...windows,
    ...documents,
    'code-added-current',
    'code-removed-current',
    'surface-inset',
    'selection-line',
  ],
  'text-quiet': [
    ...windows,
    ...documents,
    'surface-inset',
    'selection-line',
    'control-hover',
    'control-selected',
  ],
  'text-faded': ['surface', 'surface-raised'],
  link: [...windows, ...documents, 'surface-inset', 'control-hover', 'selection-line'],
  attention: windows,
  danger: ['surface', 'surface-raised'],
  'control-text': [...windows, 'control-hover'],
  'control-selected-text': ['control-selected'],
  'control-active-text': ['control-active'],
  'action-text': ['action'],
  'selection-text': ['selection'],
  'alert-text': ['alert'],
  'match-text': ['match'],
  'match-current-text': ['match-current'],
  added: ['surface', 'surface-raised', 'surface-sidebar', 'control-hover', 'control-selected'],
  removed: ['surface', 'surface-raised', 'surface-sidebar', 'control-hover', 'control-selected'],
  'document-added-text': ['document-added-word'],
  'document-removed-text': ['document-removed-word'],
  'document-added-sign': ['document-added', 'selection-line'],
  'document-removed-sign': ['document-removed', 'selection-line'],
  'code-text': code,
  'code-number': [
    'code',
    'code-added-current',
    'code-removed-current',
    'surface-inset',
    'selection-line',
  ],
  'code-viewed': ['code', 'document'],
  'code-viewed-picked': ['selection-line', 'surface-inset'],
  'code-added-sign': ['code-added', 'code-added-current', 'selection-line'],
  'code-removed-sign': ['code-removed', 'code-removed-current', 'selection-line'],
  'code-moved-sign': ['code-moved', 'selection-line'],
  'code-moved-other-sign': ['code-moved-other', 'selection-line'],
  'syntax-keyword': code,
  'syntax-string': code,
  'syntax-comment': code,
  'syntax-constant': code,
  'syntax-function': code,
  'syntax-parameter': code,
};

/** Colors that never sit behind or inside text. */
const lines = [
  'added-bar',
  'removed-bar',
  'moved-bar',
  'moved-other-bar',
  'edited-bar',
  'border',
  'shadow',
  'shadow-dialog',
  'control-edge',
  'control-icon',
  'control-selected-mark',
  'focus',
];

const backgrounds = Object.values(pairs).flat();
const expected = new Set([...Object.keys(pairs), ...backgrounds, ...lines]);

/** A syntax theme sets only these. It keeps the others, because they carry meaning. */
const syntaxNames = Object.keys(pairs).filter((name) =>
  /^(code-(text|viewed)$|syntax-)/u.test(name),
);

const syntax = new Set(syntaxNames);

const channelMaximum = 255;
const linearLimit = 0.04045;
const linearDivisor = 12.92;
const curveOffset = 0.055;
const curveExponent = 2.4;
const redWeight = 0.2126;
const greenWeight = 0.7152;
const blueWeight = 0.0722;
const flare = 0.05;

const linear = (pair: string) => {
  const channel = Number.parseInt(pair, 16) / channelMaximum;

  return channel <= linearLimit
    ? channel / linearDivisor
    : ((channel + curveOffset) / (1 + curveOffset)) ** curveExponent;
};

/** Relative luminance as WCAG 2.2 defines it. */
const luminance = (hex: string) => {
  const [red = 0, green = 0, blue = 0] = Array.from(hex.matchAll(/[\da-f]{2}/giu), ([pair]) =>
    linear(pair),
  );

  return redWeight * red + greenWeight * green + blueWeight * blue;
};

const contrast = (first: string, second: string) => {
  const [dark = 0, light = 0] = [luminance(first), luminance(second)].toSorted((a, b) => a - b);

  return (light + flare) / (dark + flare);
};

const colorProblems = (
  colors: ReadonlyMap<string, string>,
  wanted: ReadonlySet<string>,
): string[] => {
  const problems: string[] = [];

  for (const name of wanted) {
    if (!colors.has(name)) {
      problems.push(`Add --color-${name}. Every theme and color scheme defines every color.`);
    }
  }

  for (const [name, value] of colors) {
    if (expected.has(name) && !wanted.has(name)) {
      problems.push(`Leave --color-${name} out. A syntax theme only colors the text of code.`);
    } else if (!expected.has(name)) {
      problems.push(`List --color-${name} in scripts/themeProblems.ts, with its backgrounds.`);
    }

    if (!/^#[\da-f]{6}$/iu.test(value)) {
      problems.push(`Write --color-${name} as a six-digit hex color, so contrast can be checked.`);
    }
  }

  return problems;
};

const contrastProblems = (
  colors: ReadonlyMap<string, string>,
  behind: ReadonlyMap<string, string>,
): string[] => {
  const problems: string[] = [];

  for (const [name, value] of colors) {
    for (const background of pairs[name] ?? []) {
      const ratio = contrast(value, behind.get(background) ?? '');

      if (ratio < minimum) {
        const pair = `--color-${name} on --color-${background}`;

        problems.push(`${pair} is ${ratio.toFixed(2)}:1. Text needs ${String(minimum)}:1.`);
      }
    }
  }

  return problems;
};

const isSyntax = (block: Block) =>
  block instanceof Rule && block.selector.startsWith('[data-syntax=');

export const themeProblems = (theme: string): string[] => {
  const problems: string[] = [];
  const blocks = new Map<Block, Map<string, string>>();

  // A color scheme can also sit inside a rule, so group by the block that holds the color.
  parse(theme).walkDecls(/^--color-/u, ({ parent, prop, value }) => {
    const colors = blocks.get(parent) ?? new Map<string, string>();

    colors.set(prop.slice('--color-'.length), value);
    blocks.set(parent, colors);
  });

  // A syntax theme shows on the colors of the window in the same color scheme.
  const windowOf = (block: Block) =>
    Array.from(blocks).find(([other]) => !isSyntax(other) && other?.parent === block?.parent)?.[1];

  for (const [block, colors] of blocks) {
    const window = isSyntax(block) ? windowOf(block) : colors;
    const wanted = isSyntax(block) ? syntax : expected;
    const found = colorProblems(colors, wanted);

    problems.push(...found);

    if (!window) {
      problems.push('Add the colors of the window in the color scheme of each syntax theme.');
    }

    // Contrast means nothing until every color is there and can be read.
    if (window && found.length === 0) {
      problems.push(...contrastProblems(colors, window));
    }
  }

  return problems;
};
