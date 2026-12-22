import { Option, Schema, Struct } from 'effect';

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
  /** In pixels. The style sheet sizes the sidebar until the reader does. */
  filesWidth: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
});

export const defaultChoices: typeof Choices.Type = {
  grouping: 'folder',
  markdown: 'rendered',
  layout: 'automatic',
  wrap: true,
};

/** Only the choices that changed, so a window never saves over what another one chose. */
export const ChoiceChanges = Schema.Struct(Struct.map(Choices.fields, Schema.optionalKey));

const version = 3;

/**
 * The formats that can be read: the current one and the one before it. Every change to the saved
 * fields, a new choice too, needs a new version.
 */
const formats = new Map<number, Schema.Decoder<typeof ChoiceChanges.Type>>([
  [version, ChoiceChanges],
  [version - 1, ChoiceChanges.mapFields(Struct.omit(['wrap']))],
]);

const Record = Schema.fromJsonString(
  Schema.StructWithRest(Schema.Struct({ version: Schema.Int }), [
    Schema.Record(Schema.String, Schema.Unknown),
  ]),
);

const decodeRecord = Schema.decodeOption(Record);

type ParsedChoices =
  | { readonly state: 'saved'; readonly saved: typeof ChoiceChanges.Type }
  | { readonly state: 'damaged' | 'retired' | 'newer' };

export const parseChoices = (text: string): ParsedChoices => {
  const record = decodeRecord(text);

  if (Option.isNone(record)) {
    return { state: 'damaged' };
  }

  const { version: savedVersion, ...fields } = record.value;

  if (savedVersion > version) {
    return { state: 'newer' };
  }

  const format = formats.get(savedVersion);

  if (!format) {
    return { state: 'retired' };
  }

  const saved = Schema.decodeOption(format)(fields, { onExcessProperty: 'error' });

  return Option.isSome(saved) ? { state: 'saved', saved: saved.value } : { state: 'damaged' };
};

export const formatChoices = (saved: typeof ChoiceChanges.Type): string =>
  JSON.stringify({ version, ...saved }, null, 2) + '\n';
