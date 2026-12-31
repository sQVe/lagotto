import type { Node, Tree } from '@vscode/tree-sitter-wasm';
import { Effect } from 'effect';

import { descriptionIn } from './description.ts';
import { treeReader } from './parser.ts';
import { childrenOf } from './reading.ts';

const declarations = new Set([
  'function_declaration',
  'generator_function_declaration',
  'method_definition',
  'class_declaration',
  'abstract_class_declaration',
  'type_alias_declaration',
  'interface_declaration',
  'enum_declaration',
]);

const assignments = new Set([
  'variable_declarator',
  'public_field_definition',
  'pair',
  'field_definition',
]);

const functions = new Set(['arrow_function', 'function_expression', 'generator_function', 'class']);

const testName = (node: Node) => {
  const call = node.childForFieldName('function')?.text ?? '';

  if (!/^(?:test|it|describe)(?:\.(?:only|skip|effect|live|concurrent))*$/u.test(call)) {
    return undefined;
  }

  const args = node.childForFieldName('arguments');
  const [title, body] = args ? childrenOf(args) : [];

  return title?.type === 'string' && body && functions.has(body.type)
    ? title.text.slice(1, -1)
    : undefined;
};

const isNamedExpression = (node: Node) =>
  functions.has(node.type) && !assignments.has(node.parent?.type ?? '');

const nameOf = (node: Node) => {
  if (node.type === 'call_expression') {
    return testName(node);
  }

  if (declarations.has(node.type) || isNamedExpression(node)) {
    return node.childForFieldName('name')?.text;
  }

  if (assignments.has(node.type)) {
    const value = node.childForFieldName('value');

    const name =
      node.childForFieldName('name') ??
      node.childForFieldName('key') ??
      node.childForFieldName('property');

    if (value && functions.has(value.type)) {
      return name?.text;
    }
  }

  return undefined;
};

const declarationOf = (node: Node) => {
  const parent = node.parent;

  if (parent?.type === 'expression_statement') {
    return parent;
  }

  const statement =
    node.type === 'variable_declarator' && parent?.firstNamedChild?.id === node.id ? parent : node;

  const outer = statement.parent;

  return outer?.type === 'export_statement' ? outer : statement;
};

const commentsAbove = (node: Node) => {
  const comments: Node[] = [];
  let first = node;
  let previous = first.previousNamedSibling;

  while (
    previous?.type === 'comment' &&
    previous.endPosition.row + 1 === first.startPosition.row &&
    previous.previousSibling?.endPosition.row !== previous.startPosition.row
  ) {
    comments.unshift(previous);
    first = previous;
    previous = first.previousNamedSibling;
  }

  return comments;
};

const isFunction = (node: Node) => {
  const { type } = assignments.has(node.type) ? (node.childForFieldName('value') ?? node) : node;

  return type.includes('function') || type === 'method_definition';
};

const boundaries = ({ rootNode }: Tree, text: string) => {
  const scopes = [];

  if (rootNode.hasError) {
    return undefined;
  }

  const pending = [rootNode];

  while (pending.length > 0) {
    const node = pending.pop();

    if (!node || node.startPosition.row === node.endPosition.row) {
      continue;
    }

    const name = nameOf(node);

    if (name !== undefined && name !== '') {
      const declaration = declarationOf(node);
      const first = declaration.startPosition.row + 1;
      const last = node.endPosition.row + 1;

      const comments = commentsAbove(declaration);
      const start = (comments[0] ?? declaration).startPosition.row + 1;

      // The tree can have other words than the file, in the same places.
      const about = isFunction(node)
        ? descriptionIn(comments.map((comment) => text.slice(comment.startIndex, comment.endIndex)))
        : undefined;

      scopes.push({ name, first, last, start, ...(about ? { about } : {}) });
    }

    for (const child of childrenOf(node).toReversed()) {
      pending.push(child);
    }
  }

  return scopes.length > 0 ? scopes : undefined;
};

export const boundariesIn = Effect.fn('boundariesIn')(function* (path: string, text: string) {
  const read = yield* treeReader();

  return yield* read(path, text, (tree) => boundaries(tree, text));
});
