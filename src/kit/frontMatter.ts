import { isMap, isScalar, parseDocument } from 'yaml';

const scalar = (value: unknown) => {
  if (!isScalar(value) || value.comment != null || value.commentBefore != null) {
    return undefined;
  }

  if (value.anchor !== undefined || value.tag !== undefined) {
    return undefined;
  }

  const text = value.value;

  return typeof text === 'string' && text.length > 0 && !/[\t\n\r]/u.test(text) ? text : undefined;
};

export const frontMatter = (text: string): string[] | undefined | null => {
  const doc = parseDocument(text, { schema: 'failsafe', logLevel: 'silent' });

  if (doc.errors.length > 0 || !isMap(doc.contents)) {
    return null;
  }

  if (doc.warnings.length > 0) {
    return undefined;
  }

  const keys: string[] = [];
  const values: string[] = [];

  for (const pair of doc.contents.items) {
    const key = scalar(pair.key);
    const value = scalar(pair.value);

    if (key === undefined || value === undefined) {
      return undefined;
    }

    keys.push(key);
    values.push(value);
  }

  if (keys.length !== text.split('\n').length) {
    return undefined;
  }

  return (keys.join('\t') + '\n' + values.join('\t')).split(/([\t\n])/u);
};
