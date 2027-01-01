import type { Node, Tree } from '@vscode/tree-sitter-wasm';

import { isFunction } from './owners.ts';
import { childrenOf, positionOf, unwrap } from './reading.ts';
import type { Position } from './scopes.ts';

const declarations = new Set([
  'function_declaration',
  'generator_function_declaration',
  'function_expression',
  'generator_function',
]);

const fields = new Set(['public_field_definition', 'field_definition', 'pair']);
const classes = new Set(['class_declaration', 'abstract_class_declaration']);
const variables = new Set(['lexical_declaration', 'variable_declaration']);
const lists = new Set(['program', 'class_body', 'statement_block']);

/**
 * Whether a value is a function, or one that a call gives back. Inside other code, a function in a
 * call is most often used up by it, as in `list.map`. Only a generator is not.
 */
const givesFunction = (value: Node | null, isAtTop: boolean) => {
  const args = value?.type === 'call_expression' ? value.childForFieldName('arguments') : null;

  const isGiven =
    args !== null &&
    childrenOf(args).some((given) =>
      isAtTop ? isFunction(given) : given.type === 'generator_function',
    );

  return isFunction(value) || isGiven;
};

const isTopVariable = ({ parent }: Node) => {
  const outer = parent?.parent;

  return outer?.type === 'program' || outer?.parent?.type === 'program';
};

/** Whether a name can stand for the function. `isInside` is for code in some function. */
const isNamed = (node: Node, isInside: boolean) => {
  const { type, parent } = node;

  if (type === 'variable_declarator') {
    const isAtTop = isTopVariable(node);
    const value = unwrap(node.childForFieldName('value'));

    const isHolder = isAtTop && isInside;

    return isHolder || givesFunction(value, isAtTop);
  }

  if (type === 'method_definition') {
    return parent?.type !== 'class_body' || node.childForFieldName('name')?.text !== 'constructor';
  }

  if (fields.has(type)) {
    return isFunction(unwrap(node.childForFieldName('value')));
  }

  const isClass = classes.has(type) && isInside;

  return isClass || declarations.has(type);
};

const nameOf = (node: Node, isInside: boolean) => {
  const name =
    node.childForFieldName('name') ??
    node.childForFieldName('property') ??
    node.childForFieldName('key');

  const isSimple = name?.type.endsWith('identifier') === true;

  return isSimple && isNamed(node, isInside) ? name : undefined;
};

/** The part that the lines are about: the only one of a list, or what an export declares. */
const partIn = (node: Node, first: number, last: number): Node => {
  if (lists.has(node.type)) {
    const touched = childrenOf(node).filter(
      ({ startPosition, endPosition }) => startPosition.row <= last && endPosition.row >= first,
    );

    const [part, ...others] = touched.filter(({ type }) => type !== 'comment');

    return part && others.length === 0 ? partIn(part, first, last) : node;
  }

  const declaration = node.childForFieldName('declaration');
  const [variable, ...others] = variables.has(node.type) ? childrenOf(node) : [];

  if (declaration) {
    return partIn(declaration, first, last);
  }

  return variable && others.length === 0 ? variable : node;
};

/** Finds the name of the innermost function that has all of these lines, counted from 1. */
export const functionAround = (
  { rootNode }: Tree,
  text: string,
  first: number,
  last: number,
): Position | undefined => {
  const lines = text.split('\n').slice(first - 1, last);
  const from = lines.findIndex((line) => line.trim() !== '');
  const to = lines.findLastIndex((line) => line.trim() !== '');

  if (from === -1) {
    return undefined;
  }

  const start = { row: first - 1 + from, column: lines[from]?.search(/\S/u) ?? 0 };
  const end = { row: first - 1 + to, column: lines[to]?.trimEnd().length ?? 0 };
  const touched = rootNode.descendantForPosition(start, end);
  let isInside = false;

  for (let node = touched && partIn(touched, start.row, end.row); node; node = node.parent) {
    isInside ||= isFunction(node) || node.type === 'method_definition';

    const name = nameOf(node, isInside);

    if (name) {
      return positionOf(name);
    }
  }

  return undefined;
};
