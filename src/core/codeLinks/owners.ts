import type { Node } from '@vscode/tree-sitter-wasm';

import { childrenOf, unquote, unwrap } from './reading.ts';
import type { Binding, Position, Scope } from './scopes.ts';
import { keyOf } from './taken.ts';

type Point = readonly [line: number, character: number];

/** A declaration at the top of a file, or a method in one, and the code it takes. */
export interface Owner {
  /** With the class or the object before it, for a method. */
  readonly name: string;
  readonly from: Point;
  readonly to: Point;
  /** What leads to it. A method of a class has none, because the rules do not follow objects. */
  readonly bindings: readonly Binding[];
  /** The property of an object that it is, which code that takes another property does not use. */
  readonly part?: string;
  /** Whether it only hands names on, as an import does, and uses none of them. */
  readonly handsOn: boolean;
}

const functionTypes = new Set(['arrow_function', 'function_expression', 'generator_function']);

const fields = new Set(['public_field_definition', 'field_definition']);

export const isFunction = (node: Node | null): boolean =>
  node !== null && functionTypes.has(node.type);

const pointsOf = ({ startPosition, endPosition }: Node) => ({
  from: [startPosition.row + 1, startPosition.column] as const,
  to: [endPosition.row + 1, endPosition.column] as const,
});

const handingOn = (node: Node): Owner => ({
  ...pointsOf(node),
  name: '',
  bindings: [],
  handsOn: true,
});

/** The methods of a class, and its fields that hold a function. A constructor runs as the class. */
const methodsOf = (body: Node, className: string): Owner[] =>
  childrenOf(body).flatMap((member) => {
    const isField =
      fields.has(member.type) && isFunction(unwrap(member.childForFieldName('value')));

    const name = member.childForFieldName('name') ?? member.childForFieldName('property');
    const isMethod = member.type === 'method_definition' && name?.text !== 'constructor';
    const isCode = isField || isMethod;

    return name && isCode
      ? [
          {
            ...pointsOf(member),
            name: className + '.' + unquote(name),
            bindings: [],
            handsOn: false,
          },
        ]
      : [];
  });

/** The properties of an object, which code can take one by one. */
const propertiesOf = (object: Node, name: string, bindings: readonly Binding[]): Owner[] => {
  // Through `this`, one property can use another.
  const isApart = !/\bthis\b/u.test(object.text);

  return childrenOf(object).flatMap((member) => {
    const isShort = member.type === 'shorthand_property_identifier';
    const key = member.childForFieldName('key') ?? member.childForFieldName('name');
    const known = isShort ? member : key;

    if (!known || known.type === 'computed_property_name') {
      return [];
    }

    const part = keyOf(known);

    return [
      {
        ...pointsOf(member),
        name: name + '.' + unquote(known),
        bindings,
        ...(isApart && part !== undefined && { part }),
        handsOn: false,
      },
    ];
  });
};

/** What a declaration holds that leads on by itself. */
const partsOf = (holder: Node | null, name: string, bindings: readonly Binding[]): Owner[] => {
  const value = unwrap(holder);
  const body = value?.type.includes('class') === true ? value.childForFieldName('body') : null;

  if (value?.type === 'object') {
    return propertiesOf(value, name, bindings);
  }

  return body ? methodsOf(body, name) : [];
};

const namesOf = (pattern: Node) =>
  pattern.type === 'identifier'
    ? [pattern]
    : pattern
        .descendantsOfType(['identifier', 'shorthand_property_identifier_pattern'])
        .filter((name) => name !== null);

/** Lists who owns the code of a file. Code that nobody owns runs when the file loads. */
export const ownersIn = (
  root: Node,
  { bindings }: Pick<Scope, 'bindings'>,
  defaultBinding: Binding | undefined,
): readonly Owner[] => {
  const declaredAt = ({ text, startPosition: { row, column } }: Node) => {
    const binding = bindings.get(text);
    const places = binding?.definitions ?? [];
    const isHere = places.some(({ line, start }) => line === row + 1 && start === column);

    return binding && isHere ? [binding] : [];
  };

  const variable = (node: Node): Owner[] => {
    const pattern = node.childForFieldName('name');
    const own = pattern ? namesOf(pattern).flatMap(declaredAt) : [];

    if (own.some(({ imported }) => imported !== undefined)) {
      return [handingOn(node)];
    }

    const name = own.map((binding) => binding.name).join(', ');
    const value = node.childForFieldName('value');

    return [
      { ...pointsOf(node), name, bindings: own, handsOn: false },
      ...partsOf(value, name, own),
    ];
  };

  const declared = (node: Node): Owner[] => {
    if (node.type === 'import_statement' || node.type === 'import_alias') {
      return [handingOn(node)];
    }

    if (node.type === 'lexical_declaration' || node.type === 'variable_declaration') {
      return childrenOf(node).flatMap(variable);
    }

    if (node.type === 'ambient_declaration' || node.type === 'expression_statement') {
      return childrenOf(node).flatMap((child) =>
        child.type.endsWith('expression') ? [] : declared(child),
      );
    }

    const name = node.childForFieldName('name');
    const own = name ? declaredAt(name) : [];

    return name && own.length > 0
      ? [
          { ...pointsOf(node), name: name.text, bindings: own, handsOn: false },
          ...partsOf(node, name.text, own),
        ]
      : [];
  };

  const exported = (node: Node): Owner[] => {
    const declaration = node.childForFieldName('declaration');
    const value = node.childForFieldName('value');
    const isDefault = node.children.some((child) => child?.type === 'default');
    const own = declaration ? declared(declaration) : [];
    const given = declaration ?? value;
    const isNew = isDefault && given !== null && given.type !== 'identifier';

    if (own.some((owner) => owner.bindings.length > 0)) {
      return own;
    }

    if (!isNew || !defaultBinding) {
      return [handingOn(node)];
    }

    const name = 'default';
    const owner = { ...pointsOf(node), name, bindings: [defaultBinding], handsOn: false };

    return [owner, ...partsOf(given, name, [defaultBinding])];
  };

  return childrenOf(root).flatMap((node) =>
    node.type === 'export_statement' ? exported(node) : declared(node),
  );
};

const isBefore = (a: Point, b: Point) => (a[0] - b[0] || a[1] - b[1]) <= 0;

/** The names that another version can know an owner by. One declaration can have several. */
export const namesOfOwner = ({ name, bindings, part }: Owner): readonly string[] =>
  part === undefined && bindings.length > 1 ? bindings.map((binding) => binding.name) : [name];

/** The innermost owner of the code at a place. */
export const ownerAt = (
  owners: readonly Owner[],
  { line, start }: Pick<Position, 'line' | 'start'>,
): Owner | undefined => {
  const at = [line, start] as const;

  return owners.findLast(({ from, to }) => isBefore(from, at) && isBefore(at, to));
};
