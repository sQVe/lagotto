import type { Node } from '@vscode/tree-sitter-wasm';

import { publish } from './namespaces.ts';
import {
  add,
  assigned,
  childrenOf,
  declaredBy,
  every,
  isSame,
  linkTo,
  positionOf,
  unquote,
  value,
  visitChildren,
} from './reading.ts';
import type { Link, Reading, Visit } from './reading.ts';
import type { Binding, Scope } from './scopes.ts';

const whole = ['value', 'namespace'] as const;

const childOf = (node: Node, kind: string) => childrenOf(node).find((child) => child.type === kind);

const sourceOf = (node: Node) => {
  const source = node.childForFieldName('source');

  return source ? unquote(source) : undefined;
};

/** The names in braces, and what each is called on the other side. */
const pairsIn = (clause: Node) =>
  childrenOf(clause).flatMap((specifier) => {
    const name = specifier.childForFieldName('name');
    const alias = specifier.childForFieldName('alias');

    return name ? [{ name, alias }] : [];
  });

const importNames = (reading: Reading, clause: Node, scope: Scope, from: string) => {
  for (const { name, alias } of pairsIn(clause)) {
    const imported = { from, name: unquote(name) };

    add(reading, alias ?? name, scope, every, imported);

    if (alias && name.type !== 'string') {
      reading.references.push({ node: name, find: () => ({ imported }) });
    }
  }
};

export const visitImport: Visit = (node, scope, reading) => {
  const required = childOf(node, 'import_require_clause');

  if (required) {
    const name = childOf(required, 'identifier');
    const file = sourceOf(required);

    if (name && file !== undefined) {
      add(reading, name, scope, every, { from: file, name: assigned });
    }

    return;
  }

  const from = sourceOf(node);
  const clause = childOf(node, 'import_clause');

  if (from === undefined || !clause) {
    return;
  }

  for (const child of childrenOf(clause)) {
    if (child.type === 'identifier') {
      add(reading, child, scope, every, { from, name: 'default' });
    } else if (child.type === 'namespace_import') {
      for (const name of childrenOf(child)) {
        add(reading, name, scope, whole, { from, name: '*' });
      }
    } else {
      importNames(reading, child, scope, from);
    }
  }
};

const exportNames = (reading: Reading, clause: Node, scope: Scope, from: string | undefined) => {
  // A namespace has exports of its own, which no import can name.
  const inside: Reading['exported'] = new Map();
  const exported = scope === reading.top ? reading.exported : inside;

  for (const { name, alias } of pairsIn(clause)) {
    const link: Link | undefined =
      from === undefined ? undefined : { imported: { from, name: unquote(name) } };

    const findLocal = linkTo(name, scope, every);
    const find = () => link ?? findLocal();

    exported.set(unquote(alias ?? name), find);

    for (const written of [name, alias]) {
      if (written && written.type !== 'string') {
        reading.references.push({ node: written, find });
      }
    }
  }
};

const exportDeclaration = (reading: Reading, node: Node, scope: Scope, keyword?: Node | null) => {
  const own = declaredBy(reading, scope, () => {
    reading.visit(node, scope, reading);
  });

  for (const binding of own) {
    const name = keyword ? 'default' : binding.name;

    reading.exported.set(name, () => ({ binding }));
  }

  return own.length > 0;
};

const exportDefault = (reading: Reading, node: Node, scope: Scope, keyword: Node) => {
  const definitions = [positionOf(keyword)];
  const binding: Binding = { name: 'default', meanings: new Set(value), definitions };
  const findLocal = linkTo(node, scope, every);
  const isName = node.type === 'identifier';
  const find = isName ? findLocal : () => ({ binding });

  reading.exported.set('default', find);
};

const exportFrom = (reading: Reading, node: Node, from: string) => {
  const namespace = childOf(node, 'namespace_export');
  const [name] = namespace ? childrenOf(namespace) : [];

  if (!name) {
    reading.stars.push(from);

    return;
  }

  const definitions = [positionOf(name)];
  const binding: Binding = { name: unquote(name), meanings: new Set(whole), definitions };

  reading.exported.set(binding.name, () => ({ binding }));
  reading.references.push({ node: name, find: () => ({ binding }) });
};

/** A namespace has exports of its own, which no import can name. */
const exportInside: Visit = (node, scope, reading) => {
  const clause = childOf(node, 'export_clause');

  const own = declaredBy(reading, scope, () => {
    if (!clause) {
      visitChildren(node, scope, reading);
    }
  });

  publish(scope, own);

  if (clause) {
    exportNames(reading, clause, scope, sourceOf(node));
  }
};

const exportOwn: Visit = (node, scope, reading) => {
  const keyword = node.children.find((child) => child?.type === 'default');
  const declaration = node.childForFieldName('declaration');
  const target = declaration ?? node.childForFieldName('value');

  for (const child of childrenOf(node)) {
    if (!isSame(child, target)) {
      reading.visit(child, scope, reading);

      continue;
    }

    const isNamed = exportDeclaration(reading, child, scope, keyword);

    if (keyword && !(declaration && isNamed)) {
      exportDefault(reading, child, scope, keyword);
    }
  }

  const [given] = childrenOf(node);

  if (given && node.children.some((child) => child?.type === '=')) {
    reading.exported.set(assigned, linkTo(given, scope, every));
  }
};

export const visitExport: Visit = (node, scope, reading) => {
  const from = sourceOf(node);
  const clause = childOf(node, 'export_clause');

  if (scope !== reading.top) {
    exportInside(node, scope, reading);
  } else if (clause) {
    exportNames(reading, clause, scope, from);
  } else if (from === undefined) {
    exportOwn(node, scope, reading);
  } else {
    exportFrom(reading, node, from);
  }
};
