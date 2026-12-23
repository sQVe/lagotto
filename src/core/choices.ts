import { Schema, Struct } from 'effect';

import { savedFormat } from './savedFormat.ts';

export const Grouping = Schema.Literals(['folder', 'kind']);

export const Markdown = Schema.Literals(['rendered', 'source']);

export const Layout = Schema.Literals(['automatic', 'split', 'unified']);

/** What the reader chose, the same for every repository. */
export const Choices = Schema.Struct({
  grouping: Grouping,
  markdown: Markdown,
  layout: Layout,
  /** Whether long lines of code continue on the next row. */
  wrap: Schema.Boolean,
  /** Whether the sidebar is open. */
  sidebar: Schema.Boolean,
  /** In pixels. The style sheet sizes the sidebar until the reader does. */
  filesWidth: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
});

export const defaultChoices: typeof Choices.Type = {
  grouping: 'folder',
  markdown: 'rendered',
  layout: 'automatic',
  wrap: true,
  sidebar: true,
};

/** Only the choices that changed, so a window never saves over what another one chose. */
export const ChoiceChanges = Schema.Struct(Struct.map(Choices.fields, Schema.optionalKey));

const version = 4;

export const { parse: parseChoices, format: formatChoices } = savedFormat(
  version,
  new Map<number, Schema.Decoder<typeof ChoiceChanges.Type>>([
    [version, ChoiceChanges],
    [version - 1, ChoiceChanges.mapFields(Struct.omit(['sidebar']))],
  ]),
  2,
);
