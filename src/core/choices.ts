import { Schema, Struct } from 'effect';

import { savedFormat } from './savedFormat.ts';

export const Grouping = Schema.Literals(['folder', 'kind']);

export const Markdown = Schema.Literals(['rendered', 'source']);

export const Layout = Schema.Literals(['automatic', 'split', 'unified']);

/** What the reader chose, the same for every repository unless it says otherwise. */
export const Choices = Schema.Struct({
  grouping: Grouping,
  markdown: Markdown,
  layout: Layout,
  /** Whether long lines of code continue on the next row. */
  wrap: Schema.Boolean,
  /** Whether to hide whitespace changes, in the files where they have no meaning. */
  hideWhitespace: Schema.Boolean,
  /** Whether the sidebar is open. */
  sidebar: Schema.Boolean,
  /** In pixels. The style sheet sizes the sidebar until the reader does. */
  filesWidth: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
  /** Patterns for the files to hide in this repository, as the reader wrote them. */
  hide: Schema.String,
  /** Patterns for the files to hide in every repository. */
  hideEverywhere: Schema.String,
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
};

/** Only the choices that changed, so a window never saves over what another one chose. */
export const ChoiceChanges = Schema.Struct(Struct.map(Choices.fields, Schema.optionalKey));

const SavedChoices = Schema.Struct({
  ...Struct.omit(ChoiceChanges.fields, ['hide']),
  /** The patterns of each repository, by its Git folder. */
  hidden: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
});

export type SavedChoices = typeof SavedChoices.Type;

const version = 7;

export const { parse: parseChoices, format: formatChoices } = savedFormat(
  version,
  new Map<number, Schema.Decoder<SavedChoices>>([
    [version, SavedChoices],
    [version - 1, SavedChoices.mapFields(Struct.omit(['hideEverywhere']))],
  ]),
  2,
);
