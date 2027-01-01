import type { Node } from '@vscode/tree-sitter-wasm';

import { declare, lookUp } from './scopes.ts';
import type { Binding, Imported, Meaning, Position, Scope } from './scopes.ts';

/** What a name leads to. A name without a link is one that the rules cannot follow. */
export type Link = { readonly binding: Binding } | { readonly imported: Imported };

type Find = () => Link | undefined;

interface Reference {
  readonly node: Node;
  readonly find: Find;
  /** What the code around the name asks for, when that is only one of them. */
  readonly meaning?: Meaning;
  /** Whether it is the name of a property, which code elsewhere can reach through an object. */
  readonly isMember?: boolean;
}

/** What was found in a file so far. A name is looked up once all declarations are known. */
export interface Reading {
  readonly references: Reference[];
  /** The only properties that code takes of a name, by its node, when the code says which. */
  readonly taken: Map<number, readonly string[]>;
  readonly declared: { readonly scope: Scope; readonly binding: Binding }[];
  readonly exported: Map<string, Find>;
  readonly stars: string[];
  /** What other files can reach by a way that the rules do not follow. */
  readonly reachable: Set<Binding>;
  /** The names that code assigns to after they are declared. */
  readonly written: Find[];
  /** What the file gives away whole, by assigning it to `module.exports`. */
  readonly given: Node[];
  readonly top: Scope;
  /** Whether the file has an import or an export, and so keeps its other names to itself. */
  readonly isModule: boolean;
  readonly visit: Visit;
}

export type Visit = (node: Node, scope: Scope, reading: Reading) => void;

export const value: readonly Meaning[] = ['value'];
export const type: readonly Meaning[] = ['type'];
export const every: readonly Meaning[] = ['value', 'type', 'namespace'];

/** Stands for all that a module exports by assignment. No export can have this name. */
export const assigned = 'export =';

export const unquote = (node: Node): string =>
  node.type === 'string' ? node.text.slice(1, -1) : node.text;

export const positionOf = ({ startPosition, endPosition }: Node): Position => ({
  line: startPosition.row + 1,
  start: startPosition.column,
  end: endPosition.column,
});

export const childrenOf = (node: Node): readonly Node[] =>
  node.namedChildren.filter((child) => child !== null);

export const isSame = (node: Node, other: Node | null): boolean => node.id === other?.id;

export const add = (
  { references, declared }: Reading,
  node: Node,
  scope: Scope,
  meanings: readonly Meaning[],
  imported?: Imported,
): Binding => {
  const binding = declare(scope, node.text, positionOf(node), meanings);

  if (imported) {
    binding.isUnclear = binding.definitions.length > 1;
    binding.imported = imported;
  }

  declared.push({ scope, binding });
  references.push({ node, find: () => ({ binding }) });

  return binding;
};

export const linkTo = (node: Node, scope: Scope, meanings: readonly Meaning[]): Find => {
  const name = node.text;

  return () => {
    const binding = lookUp(scope, name, meanings);

    return binding && { binding };
  };
};

/** Visits code, and answers what it declares in the scope itself. */
export const declaredBy = (
  { declared }: Reading,
  scope: Scope,
  visit: () => void,
): readonly Binding[] => {
  const first = declared.length;

  visit();

  return declared.slice(first).flatMap((made) => (made.scope === scope ? [made.binding] : []));
};

export const visitChildren: Visit = (node, scope, reading) => {
  for (const child of childrenOf(node)) {
    reading.visit(child, scope, reading);
  }
};

export const wrappers = new Set([
  'parenthesized_expression',
  'as_expression',
  'satisfies_expression',
  'non_null_expression',
]);

/** The code inside brackets and what only tells its type. */
export const unwrap = (node: Node | null): Node | null => {
  if (!node || !wrappers.has(node.type)) {
    return node;
  }

  const inner = childrenOf(node).find(({ type: kind }) => kind !== 'comment');

  return unwrap(inner ?? null);
};
