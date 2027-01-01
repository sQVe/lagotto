import type { Node } from '@vscode/tree-sitter-wasm';

import {
  add,
  assigned,
  childrenOf,
  declaredBy,
  isSame,
  positionOf,
  type,
  unquote,
  value,
  visitChildren,
} from './reading.ts';
import type { Reading, Visit } from './reading.ts';
import { declare, functionScopeOf, openScope } from './scopes.ts';
import type { Meaning, Scope } from './scopes.ts';
import { notePattern } from './taken.ts';

const groups = new Set(['object_pattern', 'array_pattern', 'rest_pattern']);
const defaults = new Set(['assignment_pattern', 'object_assignment_pattern']);
const parameters = new Set(['required_parameter', 'optional_parameter']);
const propertyMarks = new Set(['accessibility_modifier', 'override_modifier', 'readonly']);
const namedExpressions = new Set(['function_expression', 'generator_function']);

/** Declares the names in a pattern in `target`. Its keys and defaults refer to names in `scope`. */
const declarePattern = (reading: Reading, node: Node, scope: Scope, target: Scope): void => {
  const children = childrenOf(node);
  const [first, second] = children;

  if (node.type === 'identifier') {
    add(reading, node, target, value);
  } else if (node.type === 'shorthand_property_identifier_pattern') {
    const binding = declare(target, node.text, positionOf(node), value);

    reading.declared.push({ scope: target, binding });
    reading.references.push({ node, isMember: true, find: () => ({ binding }) });
  } else if (groups.has(node.type)) {
    for (const child of children) {
      declarePattern(reading, child, scope, target);
    }
  } else if (defaults.has(node.type) && first && second) {
    notePattern(first, second, reading);
    declarePattern(reading, first, scope, target);
    reading.visit(second, scope, reading);
  } else if (node.type === 'pair_pattern' && first && second) {
    reading.visit(first, scope, reading);
    declarePattern(reading, second, scope, target);
  } else {
    reading.visit(node, scope, reading);
  }
};

export const visitParameter: Visit = (node, scope, reading) => {
  const pattern = node.childForFieldName('pattern');
  // Only a place in a tuple type has one, and it is a word to read that nothing can refer to.
  const label = node.childForFieldName('name');
  // In a constructor it becomes a property too.
  const isProperty = node.children.some((child) => propertyMarks.has(child?.type ?? ''));

  notePattern(pattern, node.childForFieldName('value'), reading);

  for (const child of childrenOf(node)) {
    if (isSame(child, pattern)) {
      const bindings = declaredBy(reading, scope, () => {
        declarePattern(reading, child, scope, scope);
      });

      if (isProperty) {
        bindings.forEach((binding) => reading.reachable.add(binding));
      }
    } else if (child.type === 'decorator') {
      reading.visit(child, scope.parent ?? scope, reading);
    } else if (!isSame(child, label)) {
      reading.visit(child, scope, reading);
    }
  }
};

export const visitParameters: Visit = (node, scope, reading) => {
  for (const child of childrenOf(node)) {
    if (parameters.has(child.type)) {
      visitParameter(child, scope, reading);
    } else {
      declarePattern(reading, child, scope, scope);
    }
  }
};

export const visitFunction: Visit = (node, scope, reading) => {
  const name = node.childForFieldName('name');
  const parameter = node.childForFieldName('parameter');
  // Only the function itself knows the name of an expression.
  const outer = namedExpressions.has(node.type) ? openScope(scope) : scope;
  const inner = openScope(outer, true);

  for (const child of childrenOf(node)) {
    if (isSame(child, name) && child.type === 'identifier') {
      add(reading, child, outer, value);
    } else if (isSame(child, name)) {
      reading.visit(child, scope, reading);
    } else if (isSame(child, parameter)) {
      declarePattern(reading, child, inner, inner);
    } else if (child.type === 'statement_block') {
      visitChildren(child, openScope(inner, true, inner), reading);
    } else {
      reading.visit(child, inner, reading);
    }
  }
};

/** Visits code with a name and type parameters that only it knows. */
export const visitNamed =
  (meanings: readonly Meaning[], isExpression = false): Visit =>
  (node, scope, reading) => {
    const name = node.childForFieldName('name');
    const inner = openScope(scope);
    const target = isExpression ? inner : scope;

    for (const child of childrenOf(node)) {
      if (isSame(child, name)) {
        add(reading, child, target, meanings);
      } else {
        reading.visit(child, inner, reading);
      }
    }
  };

/** Declares the first name in the code, and visits the rest. */
export const visitFirst =
  (meanings: readonly Meaning[]): Visit =>
  (node, scope, reading) => {
    const [name, ...rest] = childrenOf(node);

    if (name) {
      add(reading, name, scope, meanings);
    }

    for (const child of rest) {
      reading.visit(child, scope, reading);
    }
  };

/** The module in `require('./module')`. */
const requiredBy = (node: Node | null) => {
  const called = node?.type === 'call_expression' ? node.childForFieldName('function') : undefined;
  const given = node?.childForFieldName('arguments');
  const [module] = given ? childrenOf(given) : [];

  return called?.text === 'require' && module?.type === 'string' ? unquote(module) : undefined;
};

export const visitVariables: Visit = (node, scope, reading) => {
  const target = node.type === 'variable_declaration' ? functionScopeOf(scope) : scope;

  for (const variable of childrenOf(node)) {
    const name = variable.childForFieldName('name');
    const from = requiredBy(variable.childForFieldName('value'));

    notePattern(name, variable.childForFieldName('value'), reading);

    for (const child of childrenOf(variable)) {
      if (isSame(child, name) && child.type === 'identifier' && from !== undefined) {
        add(reading, child, target, value, { from, name: assigned });
      } else if (isSame(child, name)) {
        declarePattern(reading, child, scope, target);
      } else {
        reading.visit(child, scope, reading);
      }
    }
  }
};

export const visitForIn: Visit = (node, scope, reading) => {
  const kind = node.childForFieldName('kind')?.text;
  const left = node.childForFieldName('left');
  const inner = openScope(scope);
  const target = kind === 'var' ? functionScopeOf(scope) : inner;

  for (const child of childrenOf(node)) {
    if (isSame(child, left) && kind !== undefined) {
      declarePattern(reading, child, inner, target);
    } else {
      reading.visit(child, inner, reading);
    }
  }
};

export const visitCatch: Visit = (node, scope, reading) => {
  const parameter = node.childForFieldName('parameter');
  const inner = openScope(scope);

  for (const child of childrenOf(node)) {
    if (isSame(child, parameter)) {
      declarePattern(reading, child, inner, inner);
    } else {
      reading.visit(child, inner, reading);
    }
  }
};

/** A name after `infer` is only known in the condition and where it holds. */
export const visitConditional: Visit = (node, scope, reading) => {
  const inner = openScope(scope);
  const left = node.childForFieldName('left');
  const alternative = node.childForFieldName('alternative');

  inner.isCondition = true;

  for (const child of childrenOf(node)) {
    const isOutside = isSame(child, left) || isSame(child, alternative);
    const around = isOutside ? scope : inner;

    reading.visit(child, around, reading);
  }
};

export const visitInfer: Visit = (node, scope, reading) => {
  let target = scope;

  while (!target.isCondition && target.parent) {
    target = target.parent;
  }

  const [name, ...rest] = childrenOf(node);

  if (name) {
    add(reading, name, target, type);
  }

  for (const child of rest) {
    reading.visit(child, scope, reading);
  }
};
