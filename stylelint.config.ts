import type { Config } from 'stylelint';

const theme = 'src/kit/style/theme*.css';
const spacing = '/^(margin|padding|gap|row-gap|column-gap)/';
const radius = '/^border-.*radius$/';

const painted =
  '/^(color|fill|stroke)$|^background|^outline|^border(?!.*(radius|width|style|spacing))|-color$/';

const families = ['color', 'font', 'text', 'space', 'radius', 'size'];

/** Matches the tokens of one family, and variables that are not tokens. */
const tokens = (family: string) => {
  const others = families.filter((name) => name !== family).join('|');

  return `/^--(?!(${others})-)/`;
};

const useColor = {
  message: 'Use a --color-* token from src/kit/style/theme.css.',
};

const useToken = {
  message: 'Use a token from src/kit/style/tokens.css.',
};

const writeHex = {
  message: 'Write theme colors as six-digit hex, so contrast can be checked.',
};

const defineTokens = {
  message:
    'Define colors in src/kit/style/theme.css, other tokens in src/kit/style/tokens.css, and row heights in src/kit/style/rowHeights.ts.',
};

const colorFunctions = [
  '/^(rgb|hsl)a?$/',
  '/^(ok)?(lab|lch)$/',
  'hwb',
  'color',
  'color-mix',
  'light-dark',
];

const config: Config = {
  extends: ['stylelint-config-standard'],
  referenceFiles: ['src/**/*.css'],
  reportNeedlessDisables: true,
  reportDescriptionlessDisables: true,
  rules: {
    // Our class names use camelCase, themes need six-digit colors, and tokens sit in groups.
    'selector-class-pattern': null,
    'color-hex-length': 'long',
    'custom-property-empty-line-before': null,
    'import-notation': 'string',
    'max-nesting-depth': 1,
    'no-unknown-custom-properties': true,
    'declaration-no-important': true,
    'color-no-hex': [true, useColor],
    'color-named': ['never', useColor],
    'function-disallowed-list': [colorFunctions, useColor],
    'declaration-property-unit-allowed-list': [
      { [spacing]: ['%', 'lh'], [radius]: ['%'] },
      useToken,
    ],
    'declaration-property-value-allowed-list': [
      {
        'font-family': ['inherit', '/^var\\(/'],
        'font-size': ['inherit', '/^var\\(/'],
        font: ['inherit', '/var\\(--text-.+var\\(--font-/'],
      },
      useToken,
    ],
    'declaration-property-custom-property-allowed-list': [
      {
        [spacing]: [tokens('space')],
        [radius]: [tokens('radius')],
        [painted]: [tokens('color')],
        'font-size': [tokens('text')],
        'font-family': [tokens('font')],
        font: [tokens('text'), tokens('font')],
      },
      { message: 'Use a token made for this property.' },
    ],
    'property-disallowed-list': [['/^--(color|font|text|space|radius|size)-/'], defineTokens],
    'selector-disallowed-list': [
      ['/^(?!(from|to)$)[a-z*]/i'],
      { splitList: true, message: 'Style a class. Only src/kit/style/base.css styles bare tags.' },
    ],
  },
  overrides: [
    {
      files: [theme],
      rules: {
        'color-no-hex': null,
        'color-named': ['never', writeHex],
        'function-disallowed-list': [colorFunctions, writeHex],
        'property-disallowed-list': null,
        'property-allowed-list': [
          ['color-scheme', '/^--color-/'],
          { message: 'A theme sets only colors.' },
        ],
      },
    },
    {
      files: ['src/kit/style/tokens.css'],
      rules: { 'property-disallowed-list': [['/^--(color|size)-/'], defineTokens] },
    },
    {
      files: ['src/kit/style/base.css'],
      rules: { 'selector-disallowed-list': null },
    },
  ],
};

export default config;
