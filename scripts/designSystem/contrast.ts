import { parse } from 'postcss';

import { schemes } from './theme.ts';
import type { Scheme } from './theme.ts';

const minimum = 4.5;

const windows = ['surface', 'surface-panel', 'surface-raised', 'surface-sunken'];
const documents = ['document', 'document-edited', 'document-added', 'document-removed'];
const code = ['code', 'code-added', 'code-added-word', 'code-removed', 'code-removed-word'];

/** The backgrounds each text color appears on. */
const pairs: Readonly<Record<string, readonly string[]>> = {
  brand: ['surface', 'surface-panel'],
  text: [...windows, ...documents, 'surface-inset'],
  'text-quiet': [...windows, ...documents],
  link: [...windows, ...documents, 'control-hover'],
  attention: [...windows, 'control-hover', 'control-selected'],
  danger: ['surface'],
  'control-text': [...windows, 'control-hover'],
  'control-selected-text': ['control-selected'],
  'selection-text': ['selection'],
  'alert-text': ['alert'],
  added: ['surface-panel', 'control-hover', 'control-selected'],
  removed: ['surface-panel', 'control-hover', 'control-selected'],
  renamed: ['surface-panel', 'control-hover', 'control-selected'],
  'document-added-text': ['document-added-word'],
  'document-removed-text': ['document-removed-word'],
  'document-added-sign': ['document-added'],
  'document-removed-sign': ['document-removed'],
  'code-text': code,
  'code-number': ['code'],
  'code-added-sign': ['code-added'],
  'code-removed-sign': ['code-removed'],
  'syntax-keyword': code,
  'syntax-string': code,
  'syntax-comment': code,
  'syntax-constant': code,
  'syntax-function': code,
  'syntax-parameter': code,
};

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

const unlisted = (path: string, text: string) => {
  const problems: string[] = [];

  parse(text, { from: path }).walkDecls(
    /^(?:color|--change-color|--diffs-token-.*)$/u,
    ({ value }) => {
      const name = /var\(--color-([\w-]+)/u.exec(value)?.[1];

      if (name !== undefined && pairs[name] === undefined) {
        problems.push(
          `${path}: List the backgrounds of --color-${name} in scripts/designSystem/contrast.ts.`,
        );
      }
    },
  );

  return problems;
};

const pairProblems = ({ label, colors }: Scheme, name: string, background: string): string[] => {
  const front = colors.get('--color-' + name);
  const back = colors.get('--color-' + background);

  if (front === undefined || back === undefined) {
    const missing = front === undefined ? name : background;

    return [`${label}: Add --color-${missing}. The contrast check needs it.`];
  }

  const ratio = contrast(front, back);

  if (ratio >= minimum) {
    return [];
  }

  const pair = `--color-${name} on --color-${background}`;

  return [`${label}: ${pair} is ${ratio.toFixed(2)}:1. Text needs ${String(minimum)}:1.`];
};

export const contrastProblems = (entries: readonly (readonly [string, string])[]): string[] => {
  const problems: string[] = [];

  for (const [path, text] of entries) {
    if (path.endsWith('.css')) {
      problems.push(...unlisted(path, text));
    }
  }

  for (const scheme of schemes(entries)) {
    for (const [name, backgrounds] of Object.entries(pairs)) {
      problems.push(...backgrounds.flatMap((background) => pairProblems(scheme, name, background)));
    }
  }

  return problems;
};
