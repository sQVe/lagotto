import type { Node } from '@vscode/tree-sitter-wasm';

import { childrenOf, unquote, unwrap } from './reading.ts';
import type { Reading } from './reading.ts';

const isCode = ({ type }: Node) => type !== 'comment';

const nameTypes = /identifier$|^shorthand_property_identifier_pattern$/u;
const plainNumber = /^(?:0|[1-9]\d{0,14})$/u;

/** The name of a property, or nothing when it takes more than reading to tell. */
export const keyOf = (node: Node | null | undefined): string | undefined => {
  // An escape can stand for any character.
  if (!node || node.text.includes('\\')) {
    return undefined;
  }

  if (node.type === 'computed_property_name') {
    const key = childrenOf(node).find(isCode);

    return key?.type === 'string' ? unquote(key) : undefined;
  }

  const isNumber = node.type === 'number' && plainNumber.test(node.text);
  const isKnown = isNumber || node.type === 'string' || nameTypes.test(node.type);

  return isKnown ? unquote(node) : undefined;
};

/** The properties that a pattern takes, or nothing when it can take any. */
const keysOf = (pattern: Node): readonly string[] | undefined => {
  const parts = childrenOf(pattern).filter(isCode);

  const keys = parts.flatMap((part) => {
    const taken = part.type === 'object_assignment_pattern' ? part.firstNamedChild : part;
    const key = taken?.type === 'pair_pattern' ? taken.childForFieldName('key') : taken;

    return keyOf(key) ?? [];
  });

  return keys.length > 0 && keys.length === parts.length ? keys : undefined;
};

/** Notes that code takes only this property of an object, by its name or in brackets. */
export const noteMember = (object: Node | null, member: Node | null, { taken }: Reading): void => {
  const name = unwrap(object);
  // In brackets, a name stands for a value that only running the code tells.
  const key = member?.type === 'identifier' ? undefined : keyOf(member);

  if (name?.type === 'identifier' && key !== undefined) {
    taken.set(name.id, [key]);
  }
};

/** Notes that a pattern takes only some properties of the object that it is given. */
export const notePattern = (pattern: Node | null, given: Node | null, { taken }: Reading): void => {
  const name = pattern?.type === 'object_pattern' ? unwrap(given) : undefined;
  const keys = pattern && name?.type === 'identifier' ? keysOf(pattern) : undefined;

  if (name && keys) {
    taken.set(name.id, keys);
  }
};
