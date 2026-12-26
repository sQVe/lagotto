import { Schema, Struct } from 'effect';

import { addPattern, patternsIn } from '../pathPatterns/pathPatterns.ts';
import { savedFormat } from '../savedFile/format.ts';

export const Grouping = Schema.Literals(['folder', 'kind']);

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

/** The key that saves a comment. The other one starts a new line in it. */
export const CommentKey = Schema.Literals(['enter', 'shiftEnter']);

export const Choices = Schema.Struct({
  grouping: Grouping,
  /** Whether files that have another view than their source open in it. */
  rendered: Schema.Boolean,
  layout: Layout,
  /** Whether the review shows each file alone, unless the reader selects some. */
  oneFile: Schema.Boolean,
  wrap: Schema.Boolean,
  /** Whether to hide whitespace changes, in the files where they have no meaning. */
  hideWhitespace: Schema.Boolean,
  sidebar: Schema.Boolean,
  /** In pixels. The style sheet sizes the sidebar until the reader does. */
  filesWidth: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
  /** Patterns for the files to hide in this repository, as the reader wrote them. */
  hide: Schema.String,
  hideEverywhere: Schema.String,
  /** What `hide` is in the other repositories that were opened, by their Git folder. */
  elsewhere: Schema.Record(Schema.String, Schema.String),
  /** The name of a font for code, as the reader wrote it, or nothing for IBM Plex Mono. */
  font: Schema.String,
  /** The size of code, in pixels. */
  textSize: Schema.Int.check(Schema.isBetween({ minimum: textSizes.min, maximum: textSizes.max })),
  tabWidth: TabWidth,
  syntaxTheme: SyntaxTheme,
  /** The command that opens a file in the reader's editor, as they wrote it. */
  editor: Schema.String,
  commentKey: CommentKey,
});

export const defaultChoices: typeof Choices.Type = {
  grouping: 'folder',
  rendered: true,
  layout: 'automatic',
  oneFile: false,
  wrap: true,
  hideWhitespace: true,
  sidebar: true,
  hide: '',
  hideEverywhere: '',
  elsewhere: {},
  font: '',
  textSize: 13,
  tabWidth: tabs.usual,
  syntaxTheme: 'lagotto',
  editor: '',
  commentKey: 'shiftEnter',
};

/** Only the choices that changed, so a window never saves over what another one chose. */
export const ChoiceChanges = Schema.Struct({
  ...Struct.map(Choices.fields, Schema.optionalKey),
  /** Patterns to add to the saved `hide`, which another window may have changed. `hide` wins. */
  hideAlso: Schema.optionalKey(Schema.Array(Schema.String)),
});

/** Adds patterns to `hide`, or to those that the host has to add when only it knows `hide`. */
const alsoHide = (
  { hide, hideAlso = [] }: typeof ChoiceChanges.Type,
  patterns: readonly string[],
): typeof ChoiceChanges.Type =>
  hide === undefined
    ? { hideAlso: [...hideAlso, ...patterns] }
    : { hide: patterns.reduce((list, pattern) => addPattern(list, pattern), hide) };

/** Puts changes on top of choices, or of other changes. */
export const applyChanges = <A extends typeof ChoiceChanges.Type>(
  onto: A,
  { hideAlso = [], ...changes }: typeof ChoiceChanges.Type,
): A => ({
  ...onto,
  ...(hideAlso.length > 0 && alsoHide(onto, hideAlso)),
  ...changes,
  ...(changes.elsewhere && { elsewhere: { ...onto.elsewhere, ...changes.elsewhere } }),
});

/** Takes changes that were saved out of those that were not. */
export const withoutChanges = (
  unsaved: typeof ChoiceChanges.Type,
  saved: typeof ChoiceChanges.Type,
): typeof ChoiceChanges.Type => {
  const elsewhere = Struct.omit(unsaved.elsewhere ?? {}, Struct.keys(saved.elsewhere ?? {}));
  const added = new Set([...(saved.hideAlso ?? []), ...patternsIn(saved.hide ?? '')]);
  const hideAlso = (unsaved.hideAlso ?? []).filter((pattern) => !added.has(pattern));
  const others = Struct.omit(unsaved, [...Struct.keys(saved), 'elsewhere', 'hideAlso']);

  return {
    ...others,
    ...(Struct.keys(elsewhere).length > 0 && { elsewhere }),
    ...(hideAlso.length > 0 && { hideAlso }),
  };
};

/** What Settings shows. The reader can keep the file that holds it with their other settings. */
const settingNames = [
  'rendered',
  'layout',
  'oneFile',
  'wrap',
  'hideWhitespace',
  'hideEverywhere',
  'font',
  'textSize',
  'tabWidth',
  'syntaxTheme',
  'editor',
  'commentKey',
] as const;

const SavedSettings = Schema.Struct(Struct.pick(ChoiceChanges.fields, settingNames));

const settingVersions = { beforeOneFile: 1, oneFile: 2, editor: 3, commentKey: 4 } as const;

const sinceCommentKey = ['commentKey'] as const;
const sinceEditor = [...sinceCommentKey, 'editor'] as const;
const sinceOneFile = [...sinceEditor, 'oneFile'] as const;

export type SavedSettings = typeof SavedSettings.Type;

export const settingsIn = (changes: typeof ChoiceChanges.Type): SavedSettings =>
  Struct.pick(changes, settingNames);

export const { parse: parseSettings, format: formatSettings } = savedFormat(
  settingVersions.commentKey,
  new Map<number, Schema.Decoder<SavedSettings>>([
    [settingVersions.commentKey, SavedSettings],
    [settingVersions.editor, SavedSettings.mapFields(Struct.omit(sinceCommentKey))],
    [settingVersions.oneFile, SavedSettings.mapFields(Struct.omit(sinceEditor))],
    [settingVersions.beforeOneFile, SavedSettings.mapFields(Struct.omit(sinceOneFile))],
  ]),
  2,
);

/** Settings that were saved with the choices, until they are moved. */
const oldSettings = {
  ...Struct.omit(SavedSettings.fields, ['rendered', ...sinceOneFile]),
  markdown: Schema.optionalKey(Schema.Literals(['rendered', 'source'])),
};

const SavedChoices = Schema.Struct({
  ...Struct.pick(ChoiceChanges.fields, ['grouping', 'sidebar', 'filesWidth']),
  /** The patterns of each repository, by its Git folder. */
  hidden: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  /** The Git folders of the repositories that were opened. */
  opened: Schema.optionalKey(Schema.Array(Schema.String)),
  ...oldSettings,
});

export type SavedChoices = typeof SavedChoices.Type;

export const oldSettingsIn = (saved: SavedChoices): SavedSettings => {
  const { markdown, ...others } = Struct.pick(saved, Struct.keys(oldSettings));

  return { ...others, ...(markdown && { rendered: markdown === 'rendered' }) };
};

export const withoutOldSettings = (saved: SavedChoices): SavedChoices =>
  Struct.omit(saved, Struct.keys(oldSettings));

const versions = {
  beforeHiding: 5,
  hidden: 6,
  hiddenEverywhere: 7,
  code: 8,
  settingsApart: 9,
} as const;

const sinceApart = ['opened'] as const;
const sinceCode = [...sinceApart, 'font', 'textSize', 'tabWidth', 'syntaxTheme'] as const;
const sinceEverywhere = [...sinceCode, 'hideEverywhere'] as const;

export const { parse: parseChoices, format: formatChoices } = savedFormat(
  versions.settingsApart,
  new Map<number, Schema.Decoder<SavedChoices>>([
    [versions.settingsApart, SavedChoices],
    [versions.code, SavedChoices.mapFields(Struct.omit(sinceApart))],
    [versions.hiddenEverywhere, SavedChoices.mapFields(Struct.omit(sinceCode))],
    [versions.hidden, SavedChoices.mapFields(Struct.omit(sinceEverywhere))],
    [versions.beforeHiding, SavedChoices.mapFields(Struct.omit([...sinceEverywhere, 'hidden']))],
  ]),
  2,
);
