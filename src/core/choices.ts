import { Schema, Struct } from 'effect';

import { savedFormat } from './savedFormat.ts';

export const Grouping = Schema.Literals(['folder', 'kind']);

export const Markdown = Schema.Literals(['rendered', 'source']);

export const SyntaxTheme = Schema.Literals([
  'lagotto',
  'github',
  'catppuccin',
  'gruvbox',
  'solarized',
]);

const tabs = { narrow: 2, odd: 3, usual: 4, wide: 8 } as const;

export const TabWidth = Schema.Literals([tabs.narrow, tabs.odd, tabs.usual, tabs.wide]);

export const textSizes = { min: 10, max: 24 };

export const Layout = Schema.Literals(['automatic', 'split', 'unified']);

export const Choices = Schema.Struct({
  grouping: Grouping,
  markdown: Markdown,
  layout: Layout,
  wrap: Schema.Boolean,
  /** Whether to hide whitespace changes, in the files where they have no meaning. */
  hideWhitespace: Schema.Boolean,
  sidebar: Schema.Boolean,
  /** In pixels. The style sheet sizes the sidebar until the reader does. */
  filesWidth: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
  /** Patterns for the files to hide in this repository, as the reader wrote them. */
  hide: Schema.String,
  hideEverywhere: Schema.String,
  /** The name of a font for code, as the reader wrote it, or nothing for IBM Plex Mono. */
  font: Schema.String,
  /** The size of code, in pixels. */
  textSize: Schema.Int.check(Schema.isBetween({ minimum: textSizes.min, maximum: textSizes.max })),
  tabWidth: TabWidth,
  syntaxTheme: SyntaxTheme,
});

export const defaultChoices: typeof Choices.Type = {
  grouping: 'folder',
  markdown: 'rendered',
  layout: 'automatic',
  wrap: true,
  hideWhitespace: true,
  sidebar: true,
  hide: '',
  hideEverywhere: '',
  font: '',
  textSize: 13,
  tabWidth: tabs.usual,
  syntaxTheme: 'lagotto',
};

/** Only the choices that changed, so a window never saves over what another one chose. */
export const ChoiceChanges = Schema.Struct(Struct.map(Choices.fields, Schema.optionalKey));

const SavedChoices = Schema.Struct({
  ...Struct.omit(ChoiceChanges.fields, ['hide']),
  /** The patterns of each repository, by its Git folder. */
  hidden: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
});

export type SavedChoices = typeof SavedChoices.Type;

const versions = { beforeHiding: 5, hidden: 6, hiddenEverywhere: 7, code: 8 } as const;

const sinceCode = ['font', 'textSize', 'tabWidth', 'syntaxTheme'] as const;
const sinceEverywhere = [...sinceCode, 'hideEverywhere'] as const;

export const { parse: parseChoices, format: formatChoices } = savedFormat(
  versions.code,
  new Map<number, Schema.Decoder<SavedChoices>>([
    [versions.code, SavedChoices],
    [versions.hiddenEverywhere, SavedChoices.mapFields(Struct.omit(sinceCode))],
    [versions.hidden, SavedChoices.mapFields(Struct.omit(sinceEverywhere))],
    [versions.beforeHiding, SavedChoices.mapFields(Struct.omit([...sinceEverywhere, 'hidden']))],
  ]),
  2,
);
