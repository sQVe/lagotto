import type { Node, Tree } from '@vscode/tree-sitter-wasm';

import { readArguments } from './arguments.ts';
import type { Expression } from './arguments.ts';
import {
  visitCatch,
  visitConditional,
  visitFirst,
  visitForIn,
  visitFunction,
  visitInfer,
  visitNamed,
  visitParameter,
  visitParameters,
  visitVariables,
} from './declarations.ts';
import { visitExport, visitImport } from './exchange.ts';
import { visitAmbient, visitEnum, visitNamespace } from './namespaces.ts';
import { ownersIn } from './owners.ts';
import type { Owner } from './owners.ts';
import {
  assigned,
  childrenOf,
  every,
  isSame,
  linkTo,
  positionOf,
  type,
  unquote,
  unwrap,
  value,
  visitChildren,
} from './reading.ts';
import type { Link, Reading, Visit } from './reading.ts';
import { openScope } from './scopes.ts';
import type { Binding, Meaning, Position, Scope } from './scopes.ts';
import { noteMember, notePattern } from './taken.ts';

export interface Name extends Position {
  call?: Expression[] | 'indirect';
  readonly text: string;
  readonly link: Link | undefined;
  readonly meaning: Meaning | undefined;
  /** Whether it is the name of a property, which code elsewhere can reach through an object. */
  readonly isMember: boolean;
  /** The only properties that the code takes of it, when the code says which. */
  readonly takes?: readonly string[];
}

/** What one file says about its names, without a look at other files. */
export interface FileNames {
  readonly names: readonly Name[];
  /** An export without a link is one that the rules cannot follow. */
  readonly exports: ReadonlyMap<string, Link | undefined>;
  /** The modules of which it exports every name. */
  readonly stars: readonly string[];
  /** What other files can use. */
  readonly reachable: ReadonlySet<Binding>;
  /** What other files can use only as the property of an object. */
  readonly held: ReadonlySet<Binding>;
  readonly owners: readonly Owner[];
  /** Whether the rules read all of its code, so that what is not found is not there. */
  readonly isWhole: boolean;
}

const patternNames = ['identifier', 'shorthand_property_identifier_pattern'];

const classes: readonly Meaning[] = ['value', 'type'];

/** Where code gives a property a value: the fields of the property and of the value. */
const holders: Readonly<Record<string, readonly [string, string]>> = {
  pair: ['key', 'value'],
  public_field_definition: ['name', 'value'],
  field_definition: ['property', 'value'],
  assignment_expression: ['left', 'right'],
};

const isNamed = (property: Node | null, { text }: Node) =>
  property !== null && property.type !== 'identifier' && unquote(property) === text;

/** Expressions with a name that only they know. */
const withOwnName = new Set(['function_expression', 'generator_function', 'class']);

/** Deeper code is generated, and following it could use up the stack. */
const deepest = 1000;

const refersTo =
  (meaning: Meaning): Visit =>
  (node, scope, { references }) => {
    references.push({ node, meaning, find: linkTo(node, scope, [meaning]) });
  };

const visitProperty: Visit = (node, _, { references }) => {
  references.push({ node, isMember: true, find: () => undefined });
};

const visitBlock: Visit = (node, scope, reading) => {
  visitChildren(node, openScope(scope), reading);
};

const visitStaticBlock: Visit = (node, scope, reading) => {
  visitChildren(node, openScope(scope, true), reading);
};

/** What the parts before and after the dot are, by the code that holds them. */
const memberMeanings: Readonly<Record<string, readonly [Meaning, Meaning]>> = {
  nested_type_identifier: ['namespace', 'type'],
  nested_identifier: ['namespace', 'namespace'],
};

const meaningsAround = ({ type: kind, parent }: Node): readonly [Meaning, Meaning?] => {
  const [outside, inside] = memberMeanings[kind] ?? ['value', 'value'];

  // `import name = module.member` takes all that the member is.
  return parent?.type === 'import_alias' ? [outside] : [outside, inside];
};

const memberOf = (node: Node) => {
  if (node.type !== 'subscript_expression') {
    return node.childForFieldName('property') ?? node.childForFieldName('name');
  }

  const index = node.childForFieldName('index');

  if (
    index?.type === 'string' &&
    index.namedChildCount === 1 &&
    index.firstNamedChild?.type === 'string_fragment'
  ) {
    return index;
  }

  return null;
};

/** A member of a module that was imported whole leads to a name of that module. */
const visitMember: Visit = (node, scope, reading) => {
  const [outside, meaning] = meaningsAround(node);
  const object = node.childForFieldName('object') ?? node.childForFieldName('module');
  const member = memberOf(node);
  const isName = object?.type === 'identifier';
  const find = isName ? linkTo(object, scope, [outside]) : () => undefined;

  noteMember(object, node.childForFieldName('index') ?? member, reading);

  for (const child of childrenOf(node)) {
    if (isName && isSame(child, object)) {
      reading.references.push({ node: child, meaning: outside, find });

      continue;
    }

    if (!isSame(child, member)) {
      reading.visit(child, scope, reading);

      continue;
    }

    const key = child.type === 'string' ? child.firstNamedChild : child;

    if (!key) {
      continue;
    }

    const name = key.text;

    const findMember = () => {
      const link = find();
      const whole = link && 'binding' in link ? link.binding.imported : undefined;

      return whole?.name === '*' ? { imported: { from: whole.from, name } } : undefined;
    };

    reading.references.push({
      node: key,
      ...(meaning && { meaning }),
      isMember: true,
      find: findMember,
    });
  }
};

/** An element in lower case is one of the page, whatever else has that name. */
const isPageElement = (node: Node) => node.type === 'identifier' && /^[a-z]/u.test(node.text);

const visitElement: Visit = (node, scope, reading) => {
  const name = node.childForFieldName('name');

  for (const child of childrenOf(node)) {
    if (!isSame(child, name) || !isPageElement(child)) {
      reading.visit(child, scope, reading);
    }
  }
};

const isPattern = ({ type: kind }: Node) => kind.endsWith('_pattern');

const noteWritten = (target: Node | null, scope: Scope, { written }: Reading) => {
  const node = unwrap(target);
  const isName = node?.type === 'identifier';
  const names = node && isPattern(node) ? node.descendantsOfType(patternNames) : [];

  for (const name of isName ? [node] : names) {
    if (name) {
      written.push(linkTo(name, scope, value));
    }
  }
};

/** Whether nothing uses what the code gives back. */
const isStatement = ({ parent }: Node): boolean =>
  parent?.type === 'parenthesized_expression'
    ? isStatement(parent)
    : parent?.type === 'expression_statement';

const visitAssignment: Visit = (node, scope, reading) => {
  const left = node.childForFieldName('left');
  const right = node.childForFieldName('right');

  noteWritten(left, scope, reading);

  // Elsewhere, the code around it gets the whole object too.
  if (left?.type === 'object_pattern' && isStatement(node)) {
    notePattern(left, right, reading);
  }

  if (left?.text === 'module.exports' && right) {
    reading.given.push(node);
  }

  visitChildren(node, scope, reading);
};

const visitLoop: Visit = (node, scope, reading) => {
  if (!node.childForFieldName('kind')) {
    noteWritten(node.childForFieldName('left'), scope, reading);
  }

  visitForIn(node, scope, reading);
};

const visits: Readonly<Record<string, Visit>> = {
  statement_block: visitBlock,
  class_static_block: visitStaticBlock,
  for_statement: visitBlock,
  switch_body: visitBlock,
  for_in_statement: visitLoop,
  assignment_expression: visitAssignment,
  augmented_assignment_expression: visitAssignment,
  catch_clause: visitCatch,

  function_declaration: visitFunction,
  generator_function_declaration: visitFunction,
  function_expression: visitFunction,
  generator_function: visitFunction,
  function_signature: visitFunction,
  arrow_function: visitFunction,
  method_definition: visitFunction,
  method_signature: visitFunction,
  abstract_method_signature: visitFunction,
  call_signature: visitFunction,
  construct_signature: visitFunction,
  function_type: visitFunction,
  constructor_type: visitFunction,
  formal_parameters: visitParameters,
  required_parameter: visitParameter,
  optional_parameter: visitParameter,

  class_declaration: visitNamed(classes),
  abstract_class_declaration: visitNamed(classes),
  class: visitNamed(classes, true),
  interface_declaration: visitNamed(type),
  type_alias_declaration: visitNamed(type),
  enum_declaration: visitEnum,
  internal_module: visitNamespace,
  module: visitNamespace,
  ambient_declaration: visitAmbient,
  index_signature: visitNamed(value, true),
  mapped_type_clause: visitFirst(type),
  type_parameter: visitFirst(type),
  import_alias: visitFirst(every),
  conditional_type: visitConditional,
  infer_type: visitInfer,
  lexical_declaration: visitVariables,
  variable_declaration: visitVariables,

  import_statement: visitImport,
  export_statement: visitExport,

  member_expression: visitMember,
  subscript_expression: visitMember,
  nested_identifier: visitMember,
  nested_type_identifier: visitMember,
  jsx_opening_element: visitElement,
  jsx_closing_element: visitElement,
  jsx_self_closing_element: visitElement,
  jsx_namespace_name: () => undefined,

  identifier: refersTo('value'),
  type_identifier: refersTo('type'),
  shorthand_property_identifier: refersTo('value'),
  shorthand_property_identifier_pattern: refersTo('value'),
  property_identifier: visitProperty,
  private_property_identifier: visitProperty,
};

const nameTypes = Object.keys(visits).filter(
  (kind) => kind.endsWith('identifier') && !kind.startsWith('nested'),
);

const documentedImports = (node: Node): Name[] => {
  const comment = node.text;

  if (!comment.startsWith('/**') || !comment.includes('import')) {
    return [];
  }

  const imported =
    /\bimport\s*\(\s*['"][^'"]+['"]\s*\)\s*\.\s*([\p{ID_Start}$_][\p{ID_Continue}$]*)/gu;

  const { line, start } = positionOf(node);

  return comment.split('\n').flatMap((row, offset) => {
    const column = offset === 0 ? start : 0;

    return Array.from(row.matchAll(imported), (match) => {
      const text = match[1] ?? '';
      const end = column + match.index + match[0].length;

      return {
        text,
        line: line + offset,
        start: end - text.length,
        end,
        link: undefined,
        meaning: 'type' as const,
        isMember: false,
      };
    });
  });
};

const visitTree = (rootNode: Node) => {
  const documented: Name[] = [];
  /** Names that code with an error may declare in a way that the tree does not show. */
  const doubtful = new Set<string>();
  let depth = 0;

  const distrust = (node: Node) => {
    for (const name of node.descendantsOfType(nameTypes)) {
      if (name) {
        reading.references.push({ node: name, find: () => undefined });
      }

      if (name && node.parent?.id === rootNode.id) {
        doubtful.add(name.text);
      }
    }
  };

  const reading: Reading = {
    references: [],
    taken: new Map(),
    declared: [],
    exported: new Map(),
    stars: [],
    reachable: new Set(),
    written: [],
    given: [],
    isModule: childrenOf(rootNode).some(
      ({ type: kind }) => kind === 'import_statement' || kind === 'export_statement',
    ),
    top: openScope(undefined, true),
    visit: (node, scope) => {
      if (node.type === 'comment') {
        documentedImports(node).forEach((entry) => documented.push(entry));

        return;
      }

      if (node.type === 'ERROR' || depth >= deepest) {
        distrust(node);

        return;
      }

      depth++;
      (visits[node.type] ?? visitChildren)(node, scope, reading);
      depth--;
    },
  };

  const { references, declared, top } = reading;
  const unsure = new Set<Reading['references'][number]>();

  for (const statement of childrenOf(rootNode)) {
    const first = references.length;
    const firstDeclared = declared.length;

    reading.visit(statement, top, reading);

    // A lost bracket can leave the rest of a statement after it, and that keeps its indent.
    const isRest = rootNode.hasError && statement.startPosition.column > 0;

    if (statement.hasError || isRest) {
      references.slice(first).forEach((reference) => unsure.add(reference));
    }

    const own = declared.slice(firstDeclared).filter(({ scope }) => scope === top);
    // A lost bracket can also make parameters look like more variables after the first.
    const sure = isRest ? 0 : 1;

    if (statement.hasError || isRest) {
      own.slice(sure).forEach(({ binding }) => doubtful.add(binding.name));
    }
  }

  return { reading, unsure, doubtful, documented };
};

/** Finds what an assignment gives: what its name stands for, or a function or class with a name. */
const givenBy = (assignment: Node, { references }: Reading) => {
  const right = assignment.childForFieldName('right');
  const isExpression = right !== null && withOwnName.has(right.type);
  const name = isExpression ? right.childForFieldName('name') : right;

  return references.find(({ node }) => isSame(node, name))?.find();
};

const isDirectAssignment = ({ type: kind, parent }: Node) =>
  kind === 'assignment_expression' && parent?.parent?.type === 'program' && !parent.hasError;

const exportAssigned = (reading: Reading) => {
  const { given, exported, reachable, top } = reading;

  if (given.length === 0 || top.bindings.has('module')) {
    return;
  }

  let link: Link | undefined;

  for (const assignment of given) {
    link = givenBy(assignment, reading);

    if (link && 'binding' in link) {
      reachable.add(link.binding);
    }
  }

  // Only a single assignment that always runs tells what an import gets.
  const isAlways = given.length === 1 && given.every(isDirectAssignment);

  exported.set(assigned, () => (isAlways ? link : undefined));
};

/** Whether an object holds what a name stands for under the same name. */
const isHeld = (node: Node) => {
  if (node.type === 'shorthand_property_identifier') {
    return true;
  }

  const { parent } = node;

  if (node.type !== 'identifier' || !parent) {
    return false;
  }

  const [key, held] = holders[parent.type] ?? [];
  const target = key === undefined ? null : parent.childForFieldName(key);
  const name = target?.childForFieldName('property') ?? target;

  return held !== undefined && isSame(node, parent.childForFieldName(held)) && isNamed(name, node);
};

/** Reads the names of a file, and what each of them stands for as far as the file itself tells. */
export const namesIn = ({ rootNode }: Tree): FileNames => {
  const { reading, unsure, doubtful, documented } = visitTree(rootNode);
  const { references, exported, stars, reachable, written, top, isModule } = reading;

  for (const find of written) {
    const link = find();
    const binding = link && 'binding' in link ? link.binding : undefined;

    // It no longer has to be what it was imported as.
    if (binding) {
      binding.reassigned = true;
    }

    if (binding?.imported) {
      binding.isUnclear = true;
    }
  }

  if (!isModule) {
    exportAssigned(reading);
  }

  const check = (link: Link | undefined) => {
    const binding = link && 'binding' in link ? link.binding : undefined;
    const isAtTop = binding !== undefined && top.bindings.get(binding.name) === binding;
    const isDoubtful = isAtTop && doubtful.has(binding.name);

    return binding?.isUnclear === true || isDoubtful ? undefined : link;
  };

  const names = references.map((reference): Name => {
    const { node, meaning, isMember = false, find } = reference;
    const takes = reading.taken.get(node.id);
    const { line, start, end } = positionOf(node);
    const { text } = node;
    const link = check(find());
    const own = top.bindings.get(text)?.definitions ?? [];

    // An error inside a statement leaves no doubt about the name that it declares.
    const isSure =
      !unsure.has(reference) || own.some((place) => place.line === line && place.start === start);

    return {
      line,
      start,
      end,
      text,
      meaning,
      isMember,
      link: isSure ? link : undefined,
      ...(takes && { takes }),
    };
  });

  readArguments(references, names);
  const exports = new Map(Array.from(exported, ([name, find]) => [name, check(find())]));

  // Code elsewhere can reach what an object holds, by the same name.
  const held = references.flatMap(({ node, find }) => {
    const link = isHeld(node) ? find() : undefined;

    return link && 'binding' in link ? [link.binding] : [];
  });

  // Without an import or an export, a file shares its names or gives them away by assignment.
  const shared = isModule ? [] : top.bindings.values();

  const given = Array.from(exports.values()).flatMap((link) =>
    link && 'binding' in link ? [link.binding] : [],
  );

  const open = new Set([...reachable, ...given, ...shared]);
  const isTop = (binding: Binding) => top.bindings.get(binding.name) === binding;
  const link = exports.get('default');
  const byDefault = link && 'binding' in link ? link.binding : undefined;

  return {
    owners: ownersIn(rootNode, top, byDefault),
    isWhole: !rootNode.hasError,
    names: documented.length === 0 ? names : names.concat(documented),
    exports,
    stars,
    reachable: new Set([...open, ...held]),
    held: new Set(held.filter((binding) => !open.has(binding) && !isTop(binding))),
  };
};
