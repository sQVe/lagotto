import type { Node } from '@vscode/tree-sitter-wasm';

import { invalidate, recordArgument } from './mutations.ts';
import type { Name } from './names.ts';
import { childrenOf, isSame, positionOf, wrappers } from './reading.ts';
import type { Link, Reading } from './reading.ts';
import type { Binding, Position } from './scopes.ts';

type Field = { key: string; at: Position; value: Expression } | { spread: Expression };

export type Expression =
  | { link: Link }
  | { object: Expression; key: string }
  | { fields: Field[] }
  | { call: Link }
  | { method: Position }
  | undefined;

export interface Parameter {
  owner: Binding;
  index: number;
  key: string;
}

const deepestExpression = 64;

const parts = (node: Node) => childrenOf(node).filter((child) => child.type !== 'comment');
const linked = (link: Link | null | undefined) => (link ? { link } : undefined);

const parametersOf = (list: Node) =>
  parts(list).filter((item) => item.firstNamedChild?.type !== 'this');

const functions = new Set(['function_declaration', 'function_expression', 'arrow_function']);

const boundaries = new Set([
  ...functions,
  'method_definition',
  'generator_function',
  'generator_function_declaration',
]);

const returned = (callable: Node) => {
  const body = callable.childForFieldName('body');

  if (!body || callable.children.some((child) => child?.type === 'async')) {
    return null;
  }

  if (body.type !== 'statement_block') {
    return body;
  }

  const last = parts(body).at(-1);

  if (last?.type !== 'return_statement') {
    return null;
  }

  const pending = [...childrenOf(body)];

  while (pending.length > 0) {
    const node = pending.pop();

    if (!node || boundaries.has(node.type)) {
      continue;
    }

    if (node.type === 'return_statement' && node.id !== last.id) {
      return null;
    }

    pending.push(...childrenOf(node));
  }

  return parts(last)[0] ?? null;
};

const initializer = (node: Node | null) => {
  const parent = node?.parent;

  if (
    !node ||
    parent?.type !== 'variable_declarator' ||
    !isSame(node, parent.childForFieldName('name'))
  ) {
    return null;
  }

  return parent.parent?.firstChild?.type === 'const' ? parent.childForFieldName('value') : null;
};

const ownerName = (callable: Node) => {
  if (callable.type === 'function_declaration') {
    return callable.childForFieldName('name');
  }

  if (callable.childForFieldName('name')) {
    return null;
  }

  const parent = callable.parent;
  const name = parent?.childForFieldName('name') ?? null;

  return isSame(callable, initializer(name)) ? name : null;
};

const keyOf = (node: Node | null) => (node?.type === 'property_identifier' ? node.text : undefined);

const field = (node: Node, expression: (part: Node | null | undefined) => Expression): Field => {
  const [first] = parts(node);

  if (node.type === 'spread_element') {
    return { spread: expression(first) };
  }

  if (node.type === 'shorthand_property_identifier') {
    return { key: node.text, at: positionOf(node), value: expression(node) };
  }

  const key = node.childForFieldName('key') ?? node.childForFieldName('name');
  const text = keyOf(key);

  if (!key || text === undefined) {
    return { spread: undefined };
  }

  const method =
    node.type === 'method_definition' && !['get', 'set'].includes(node.firstChild?.type ?? '');

  const value = method ? { method: positionOf(key) } : expression(node.childForFieldName('value'));

  return { key: text, at: positionOf(key), value };
};

const mutators = new Set([
  'Object.assign',
  'Object.defineProperty',
  'Object.defineProperties',
  'Reflect.set',
  'Reflect.deleteProperty',
  'Reflect.defineProperty',
]);

const writesTo = (target: Node, use: Node, member: boolean) => {
  if (use.type === 'arguments') {
    const method = use.parent?.childForFieldName('function');

    return mutators.has(method?.text ?? '') && isSame(target, parts(use)[0] ?? null);
  }

  if (!member) {
    return false;
  }

  if (use.type === 'update_expression' || use.firstChild?.type === 'delete') {
    return true;
  }

  const writesLeft = [
    'assignment_expression',
    'augmented_assignment_expression',
    'for_in_statement',
  ].includes(use.type);

  return writesLeft && isSame(target, use.childForFieldName('left'));
};

const changesProperty = (node: Node) => {
  let target = node;
  let use = node.parent;

  while (use) {
    if (wrappers.has(use.type)) {
      target = use;
      use = target.parent;

      continue;
    }

    if (!['member_expression', 'subscript_expression'].includes(use.type)) {
      break;
    }

    if (!isSame(target, use.childForFieldName('object'))) {
      return false;
    }

    target = use;
    use = target.parent;
  }

  if (!use) {
    return false;
  }

  return writesTo(target, use, target.id !== node.id);
};

const parameterList = (group: Node) => {
  let parameter = group;
  let parent = group.parent;

  while (parent && /_(?:pattern|parameter)$/u.test(parent.type)) {
    parameter = parent;
    parent = parameter.parent;
  }

  return parent?.type === 'formal_parameters' ? { parameter, list: parent } : undefined;
};

const patternPart = (node: Node) => {
  const parent = node.parent;
  const defaulted = parent?.type.endsWith('assignment_pattern') === true;
  const named = defaulted ? parent : node;
  const pair = named.parent?.type === 'pair_pattern' ? named.parent : undefined;
  const part = pair ?? named;
  const key = pair ? keyOf(pair.childForFieldName('key')) : node.text;

  return { group: part.parent, key: defaulted ? undefined : key };
};

const atDefinition = (at: Position, name: Name) => at.line === name.line && at.start === name.start;

const passThrough = new Set([
  'import_specifier',
  'export_specifier',
  'import_clause',
  'namespace_import',
  'export_statement',
]);

const argumentsOf = (node: Node, parent: Node) => {
  const member =
    parent.type === 'member_expression' && isSame(node, parent.childForFieldName('property'));

  const callee = member ? parent : node;
  const call = callee.parent;

  return call?.type === 'call_expression' && isSame(callee, call.childForFieldName('function'))
    ? call.childForFieldName('arguments')
    : null;
};

/** Keep only the expressions needed after the parser releases the tree. */
export const readArguments = (references: Reading['references'], names: Name[]): void => {
  const links = new Map(references.map(({ node }, index) => [node.id, names[index]?.link]));
  const linkOf = (node: Node | null) => node && links.get(node.id);

  const bindingOf = (node: Node | null) => {
    const link = linkOf(node);

    return link && 'binding' in link ? link.binding : undefined;
  };

  const expression = (node: Node | null | undefined, depth = 0): Expression => {
    if (!node || node.hasError || depth >= deepestExpression) {
      return undefined;
    }

    if (wrappers.has(node.type)) {
      return expression(parts(node)[0], depth + 1);
    }

    if (node.type === 'object') {
      return {
        fields: parts(node).map((part) => field(part, (child) => expression(child, depth + 1))),
      };
    }

    if (node.type === 'call_expression') {
      const call = linkOf(node.childForFieldName('function'));

      return call ? { call } : undefined;
    }

    if (node.type === 'member_expression') {
      const property = node.childForFieldName('property');
      const link = linkOf(property);

      const key = keyOf(property);

      if (link || key === undefined) {
        return linked(link);
      }

      return { object: expression(node.childForFieldName('object'), depth + 1), key };
    }

    return linked(linkOf(node));
  };

  const parameterOf = (parameter: Node, list: Node, key: string): Parameter | 'unknown' => {
    const callable = list.parent;

    if (!callable || !functions.has(callable.type)) {
      return 'unknown';
    }

    if (parameter.childForFieldName('value') || parameter.type === 'assignment_pattern') {
      return 'unknown';
    }

    const owner = bindingOf(ownerName(callable));
    const parameters = parametersOf(list);
    const index = parameters.findIndex((item) => item.id === parameter.id);

    return owner && index !== -1 ? { owner, index, key } : 'unknown';
  };

  const pattern = (node: Node, binding: Binding) => {
    const { group, key } = patternPart(node);

    if (group?.type !== 'object_pattern') {
      return;
    }

    const value = initializer(group);

    if (value && key !== undefined) {
      binding.source = { object: expression(value), key };

      return;
    }

    const place = parameterList(group);

    if (!place) {
      return;
    }

    const { parameter, list } = place;
    const direct = isSame(group, parameter.childForFieldName('pattern') ?? parameter);

    binding.parameter = direct && key !== undefined ? parameterOf(parameter, list, key) : 'unknown';
  };

  const mutable = new Map<Binding, Expression[]>();

  const rememberAlias = (binding: Binding, source: Node | null) => {
    const value = expression(source);

    if (value) {
      const values = mutable.get(binding) ?? [];

      values.push(value);
      mutable.set(binding, values);
    }
  };

  const noteCall = (name: Name, node: Node, parent: Node) => {
    if (name.meaning === 'type') {
      return;
    }

    const args = argumentsOf(node, parent);

    if (args?.type === 'arguments') {
      const values = parts(args);
      const spread = values.findIndex((item) => item.type === 'spread_element');
      const positional = spread === -1 ? values : values.slice(0, spread);

      // An unresolved call may change an object it receives. Keep only the mutation links.
      const supplied: Expression[] | undefined = name.link ? [] : undefined;

      for (const [index, item] of positional.entries()) {
        const value = expression(item);

        supplied?.push(value);
        recordArgument(value, { callee: name, index }, mutable);
      }

      if (supplied) {
        name.call = supplied;
      }
    } else if (name.link && !passThrough.has(parent.type)) {
      name.call = 'indirect';
    }
  };

  const rememberParameter = (binding: Binding, node: Node) => {
    const place = parameterList(node);
    const callable = place?.list.parent ?? node.parent;

    if (!callable || !functions.has(callable.type)) {
      return;
    }

    const owner = bindingOf(ownerName(callable));

    if (!owner) {
      return;
    }

    const parameter = place?.parameter ?? node;
    const items = place ? parametersOf(place.list) : [callable.childForFieldName('parameter')];
    const index = items.findIndex((item) => item?.id === parameter.id);

    if (index === -1) {
      return;
    }

    const patternNode = parameter.childForFieldName('pattern') ?? parameter;

    owner.slots ??= [];

    owner.slots.push({ binding, index, rest: patternNode.type === 'rest_pattern' });
  };

  const noteDefinition = (binding: Binding | undefined, node: Node, name: Name, parent: Node) => {
    if (binding?.definitions.length !== 1) {
      return;
    }

    const [at] = binding.definitions;

    if (!at || !atDefinition(at, name)) {
      return;
    }

    const value = initializer(node);
    const callable = parent.type === 'function_declaration' ? parent : value;

    if (callable && functions.has(callable.type)) {
      if (ownerName(callable)) {
        binding.slots ??= [];
      }

      binding.result = expression(returned(callable));
    } else if (value) {
      binding.source = expression(value);
    } else {
      if (parent.type === 'variable_declarator') {
        rememberAlias(binding, parent.childForFieldName('value'));
      }

      rememberParameter(binding, node);
      pattern(node, binding);
    }
  };

  const aliases = new Set<Binding>();

  for (const [index, { node }] of references.entries()) {
    const name = names[index];
    const parent = node.parent;

    if (!name || !parent) {
      continue;
    }

    const binding = bindingOf(node);

    if (binding && changesProperty(node)) {
      aliases.add(binding);
    }

    if (
      binding &&
      parent.type === 'assignment_expression' &&
      isSame(node, parent.childForFieldName('left'))
    ) {
      rememberAlias(binding, parent.childForFieldName('right'));
    }

    noteDefinition(binding, node, name, parent);
  }

  for (const [index, { node }] of references.entries()) {
    const name = names[index];
    const parent = node.parent;

    if (name && parent) {
      noteCall(name, node, parent);
    }
  }

  invalidate(aliases, mutable);
};
