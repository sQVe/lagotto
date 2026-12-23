import { Option, Schema } from 'effect';

export type Parsed<A> =
  | { readonly state: 'saved'; readonly saved: A }
  | { readonly state: 'damaged' | 'retired' | 'newer' };

export interface SavedFormat<A> {
  readonly parse: (text: string) => Parsed<A>;
  readonly format: (saved: A) => string;
}

const Record = Schema.fromJsonString(
  Schema.StructWithRest(Schema.Struct({ version: Schema.Int }), [
    Schema.Record(Schema.String, Schema.Unknown),
  ]),
);

const decodeRecord = Schema.decodeOption(Record);

/**
 * Reads and writes a versioned file. `formats` holds the formats that can be read: the current one,
 * the one before it, and older ones that still count. Every change to the saved fields needs a new version.
 */
export const savedFormat = <A extends object>(
  version: number,
  formats: ReadonlyMap<number, Schema.Decoder<A>>,
  indent?: number,
): SavedFormat<A> => ({
  parse: (text) => {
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
  },
  format: (saved) => JSON.stringify({ version, ...saved }, null, indent) + '\n',
});
