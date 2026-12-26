import { Effect } from 'effect';

import { ReviewError } from '../../review.ts';
import { execute } from '../run.ts';

const generatedValues = new Map([
  ['set', true],
  ['true', true],
  ['unset', false],
  ['false', false],
]);

const attributeFields = 3;

/** Reads what the rules in .gitattributes say about one attribute of each file. */
export const readAttribute = Effect.fn('readAttribute')(function* (
  root: string,
  attribute: string,
  paths: readonly string[],
) {
  const values = new Map<string, string>();

  if (paths.length === 0) {
    return values;
  }

  const result = yield* execute(
    root,
    ['check-attr', '-z', '--stdin', attribute],
    paths.join('\0') + '\0',
  );

  if (result.code !== 0) {
    return yield* new ReviewError({ message: 'Git could not read the file attributes.' });
  }

  // Each record is the path, the attribute and its value.
  const fields = result.output.split('\0');

  for (let index = 0; index + 2 < fields.length; index += attributeFields) {
    values.set(fields[index] ?? '', fields[index + 2] ?? '');
  }

  return values;
});

export const readGenerated = Effect.fn('readGenerated')(function* (
  root: string,
  paths: readonly string[],
) {
  const marked = new Map<string, boolean>();

  for (const [path, value] of yield* readAttribute(root, 'linguist-generated', paths)) {
    const isMarked = generatedValues.get(value);

    if (isMarked !== undefined) {
      marked.set(path, isMarked);
    }
  }

  return marked;
});
