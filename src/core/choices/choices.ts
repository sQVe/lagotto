import { Schema, Struct } from 'effect';

import { addPattern, patternsIn } from '../pathPatterns/pathPatterns.ts';
import { savedFormat } from '../savedFile/format.ts';

interface Named {
  readonly name: string;
  readonly folderName?: string;
  readonly path: string;
}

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

const levelLayouts = ['automatic', 'split', 'unified'] as const;

export const Layout = Schema.Literals([...levelLayouts, 'connected']);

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
  /** What the reader calls projects, by their Git folder and as they wrote it. */
  names: Schema.Record(Schema.String, Schema.String),
  /** The branch that counts as the default one in projects, instead of the one that Git names. */
  compareWith: Schema.Record(Schema.String, Schema.String),
  /** The name of a font for code, as the reader wrote it, or nothing for IBM Plex Mono. */
  font: Schema.String,
  /** The size of code, in pixels. */
  textSize: Schema.Int.check(Schema.isBetween({ minimum: textSizes.min, maximum: textSizes.max })),
  tabWidth: TabWidth,
  syntaxTheme: SyntaxTheme,
  /** The command that opens a file in the reader's editor, as they wrote it. */
  editor: Schema.String,
  commentKey: CommentKey,
  /** Whether letters and signs without Ctrl or ⌘ run commands. */
  letters: Schema.Boolean,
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
  names: {},
  compareWith: {},
  font: '',
  textSize: 13,
  tabWidth: tabs.usual,
  syntaxTheme: 'lagotto',
  editor: '',
  commentKey: 'shiftEnter',
  letters: true,
};

/** Only the choices that changed, so a window never saves over what another one chose. */
export const ChoiceChanges = Schema.Struct({
  ...Struct.map(Choices.fields, Schema.optionalKey),
  /** Patterns to add to the saved `hide`, which another window may have changed. `hide` wins. */
  hideAlso: Schema.optionalKey(Schema.Array(Schema.String)),
  /** Patterns to add to those of other repositories. `elsewhere` wins. */
  alsoElsewhere: Schema.optionalKey(Schema.Record(Schema.String, Schema.Array(Schema.String))),
});

/** Adds patterns to a list that hides some already. */
export const addPatterns = (list: string, patterns: readonly string[]): string =>
  patterns.reduce((all, pattern) => addPattern(all, pattern), list);

/** Adds patterns to `hide`, or to those that the host has to add when only it knows `hide`. */
const alsoHide = (
  { hide, hideAlso = [] }: typeof ChoiceChanges.Type,
  patterns: readonly string[],
): typeof ChoiceChanges.Type =>
  hide === undefined
    ? { hideAlso: [...hideAlso, ...patterns] }
    : { hide: addPatterns(hide, patterns) };

/** The same as `alsoHide`, in other repositories. */
const alsoHideElsewhere = (
  onto: typeof ChoiceChanges.Type,
  added: NonNullable<(typeof ChoiceChanges.Type)['alsoElsewhere']>,
): typeof ChoiceChanges.Type => {
  const elsewhere = { ...onto.elsewhere };
  const alsoElsewhere = { ...onto.alsoElsewhere };

  for (const [folder, patterns] of Object.entries(added)) {
    const hidden = elsewhere[folder];

    if (hidden === undefined) {
      alsoElsewhere[folder] = [...(alsoElsewhere[folder] ?? []), ...patterns];
    } else {
      elsewhere[folder] = addPatterns(hidden, patterns);
    }
  }

  return {
    ...(Struct.keys(elsewhere).length > 0 && { elsewhere }),
    ...(Struct.keys(alsoElsewhere).length > 0 && { alsoElsewhere }),
  };
};

/** What the reader can choose for each project, by its Git folder. */
export const projectChoices = ['names', 'compareWith'] as const;

type ProjectChoices = Pick<typeof ChoiceChanges.Type, (typeof projectChoices)[number]>;

/** Puts what was chosen for some projects on top of what was chosen for others. */
const mergeProjects = (onto: ProjectChoices, changes: ProjectChoices): ProjectChoices => ({
  ...(changes.names && { names: { ...onto.names, ...changes.names } }),
  ...(changes.compareWith && { compareWith: { ...onto.compareWith, ...changes.compareWith } }),
});

/** Puts changes on top of choices, or of other changes. */
export const applyChanges = <A extends typeof ChoiceChanges.Type>(
  onto: A,
  { hideAlso = [], alsoElsewhere, ...changes }: typeof ChoiceChanges.Type,
): A => {
  const added = {
    ...onto,
    ...(hideAlso.length > 0 && alsoHide(onto, hideAlso)),
    ...(alsoElsewhere && alsoHideElsewhere(onto, alsoElsewhere)),
  };

  return {
    ...added,
    ...changes,
    ...(changes.elsewhere && { elsewhere: { ...added.elsewhere, ...changes.elsewhere } }),
    ...mergeProjects(added, changes),
  };
};

/** The patterns that were not saved, neither by adding them nor in a whole list. */
const notSaved = (
  patterns: readonly string[],
  { added = [], hide = '' }: { added?: readonly string[] | undefined; hide?: string | undefined },
) => {
  const saved = new Set([...added, ...patternsIn(hide)]);

  return patterns.filter((pattern) => !saved.has(pattern));
};

/** The names that have the same value in both. */
const sameIn = <A extends object>(one: A, other: Partial<A>) =>
  Struct.keys(one).filter((name) => one[name] === other[name]);

const projectsLeft = (unsaved: ProjectChoices, saved: ProjectChoices): ProjectChoices => {
  const all = projectChoices.map((choice) => {
    const { [choice]: before = {} } = unsaved;

    return [choice, Struct.omit(before, sameIn(before, saved[choice] ?? {}))] as const;
  });

  return Object.fromEntries(all.filter(([, left]) => Struct.keys(left).length > 0));
};

/**
 * Takes changes that were saved out of those that were not. One that changed again after it was sent
 * to be saved has another value now, and stays.
 */
export const withoutChanges = (
  unsaved: typeof ChoiceChanges.Type,
  saved: typeof ChoiceChanges.Type,
): typeof ChoiceChanges.Type => {
  const elsewhere = Struct.omit(
    unsaved.elsewhere ?? {},
    sameIn(unsaved.elsewhere ?? {}, saved.elsewhere ?? {}),
  );

  const { hide } = saved;
  const hideAlso = notSaved(unsaved.hideAlso ?? [], { added: saved.hideAlso, hide });
  const apart = ['elsewhere', ...projectChoices, 'hideAlso', 'alsoElsewhere'] as const;
  const others = Struct.omit(unsaved, [...sameIn(unsaved, saved), ...apart]);

  const alsoElsewhere = Object.entries(unsaved.alsoElsewhere ?? {})
    .map(([folder, patterns]) => {
      const known = { added: saved.alsoElsewhere?.[folder], hide: saved.elsewhere?.[folder] };

      return [folder, notSaved(patterns, known)] as const;
    })
    .filter(([, patterns]) => patterns.length > 0);

  return {
    ...others,
    ...(Struct.keys(elsewhere).length > 0 && { elsewhere }),
    ...projectsLeft(unsaved, saved),
    ...(hideAlso.length > 0 && { hideAlso }),
    ...(alsoElsewhere.length > 0 && { alsoElsewhere: Object.fromEntries(alsoElsewhere) }),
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
  'letters',
] as const;

const SavedSettings = Schema.Struct(Struct.pick(ChoiceChanges.fields, settingNames));

const settingVersions = {
  beforeOneFile: 1,
  oneFile: 2,
  editor: 3,
  commentKey: 4,
  letters: 5,
  connected: 6,
} as const;

/** The layouts that could be saved before the one that connects both sides. */
const sinceConnected = { layout: Schema.optionalKey(Schema.Literals(levelLayouts)) };
const levelSettings = SavedSettings.mapFields(Struct.assign(sinceConnected));

const sinceLetters = ['letters'] as const;
const sinceCommentKey = [...sinceLetters, 'commentKey'] as const;
const sinceEditor = [...sinceCommentKey, 'editor'] as const;
const sinceOneFile = [...sinceEditor, 'oneFile'] as const;

export type SavedSettings = typeof SavedSettings.Type;

export const settingsIn = (changes: typeof ChoiceChanges.Type): SavedSettings =>
  Struct.pick(changes, settingNames);

export const { parse: parseSettings, format: formatSettings } = savedFormat(
  settingVersions.connected,
  new Map<number, Schema.Decoder<SavedSettings>>([
    [settingVersions.connected, SavedSettings],
    [settingVersions.letters, levelSettings],
    [settingVersions.commentKey, levelSettings.mapFields(Struct.omit(sinceLetters))],
    [settingVersions.editor, levelSettings.mapFields(Struct.omit(sinceCommentKey))],
    [settingVersions.oneFile, levelSettings.mapFields(Struct.omit(sinceEditor))],
    [settingVersions.beforeOneFile, levelSettings.mapFields(Struct.omit(sinceOneFile))],
  ]),
  2,
);

/** Settings that were saved with the choices, until they are moved. */
const oldSettings = {
  ...Struct.omit(levelSettings.fields, ['rendered', ...sinceOneFile]),
  markdown: Schema.optionalKey(Schema.Literals(['rendered', 'source'])),
};

const SavedChoices = Schema.Struct({
  ...Struct.pick(ChoiceChanges.fields, ['grouping', 'sidebar', 'filesWidth']),
  /** The patterns of each repository, by its Git folder. */
  hidden: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  /** The Git folders of the repositories that were opened. */
  opened: Schema.optionalKey(Schema.Array(Schema.String)),
  /** Those that the reader removed. What they hide stays, for when they open them again. */
  removed: Schema.optionalKey(Schema.Array(Schema.String)),
  ...Struct.pick(ChoiceChanges.fields, projectChoices),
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
  removed: 10,
  names: 11,
  compareWith: 12,
} as const;

const sinceCompareWith = ['compareWith'] as const;
const sinceNames = [...sinceCompareWith, 'names'] as const;
const sinceRemoved = [...sinceNames, 'removed'] as const;
const sinceApart = [...sinceRemoved, 'opened'] as const;
const sinceCode = [...sinceApart, 'font', 'textSize', 'tabWidth', 'syntaxTheme'] as const;
const sinceEverywhere = [...sinceCode, 'hideEverywhere'] as const;

export const { parse: parseChoices, format: formatChoices } = savedFormat(
  versions.compareWith,
  new Map<number, Schema.Decoder<SavedChoices>>([
    [versions.compareWith, SavedChoices],
    [versions.names, SavedChoices.mapFields(Struct.omit(sinceCompareWith))],
    [versions.removed, SavedChoices.mapFields(Struct.omit(sinceNames))],
    [versions.settingsApart, SavedChoices.mapFields(Struct.omit(sinceRemoved))],
    [versions.code, SavedChoices.mapFields(Struct.omit(sinceApart))],
    [versions.hiddenEverywhere, SavedChoices.mapFields(Struct.omit(sinceCode))],
    [versions.hidden, SavedChoices.mapFields(Struct.omit(sinceEverywhere))],
    [versions.beforeHiding, SavedChoices.mapFields(Struct.omit([...sinceEverywhere, 'hidden']))],
  ]),
  2,
);

/** Two repositories can have the same name. */
export const byName = (one: Named, other: Named): number =>
  one.name.localeCompare(other.name) || one.path.localeCompare(other.path);

/** Shows a repository by the name that the reader gave it, if they did. */
export const rename = <A extends Named & { readonly folder: string }>(
  { folderName, ...repository }: A,
  names: (typeof Choices.Type)['names'],
): Omit<A, 'folderName'> & Pick<Named, 'folderName'> => {
  const usual = folderName ?? repository.name;
  const given = names[repository.folder]?.trim() ?? '';

  return given === '' || given === usual
    ? { ...repository, name: usual }
    : { ...repository, name: given, folderName: usual };
};
