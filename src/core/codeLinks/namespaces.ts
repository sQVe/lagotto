import type { Node } from '@vscode/tree-sitter-wasm';

import { add, childrenOf, declaredBy, every, value, visitChildren } from './reading.ts';
import type { Reading, Visit } from './reading.ts';
import { openScope } from './scopes.ts';
import type { Binding, Scope } from './scopes.ts';

/** Lets the other parts of a namespace find what one of them exports. */
export const publish = ({ parent }: Scope, exported: readonly Binding[]): void => {
  for (const binding of exported) {
    const known = parent?.bindings.get(binding.name);

    // Two parts can each hold a part of the same name.
    if (known && known !== binding) {
      known.isUnclear = true;
      binding.isUnclear = true;
    }

    parent?.bindings.set(binding.name, binding);
  }
};

const membersOf = (binding: Binding, scope: Scope) => {
  const members = binding.members ?? openScope(scope);

  binding.members = members;

  return members;
};

const reach = ({ reachable }: Reading, bindings: readonly Binding[]) => {
  for (const binding of bindings) {
    reachable.add(binding);
  }
};

export const visitEnum: Visit = (node, scope, reading) => {
  const name = node.childForFieldName('name');
  const body = node.childForFieldName('body');

  if (!name || !body) {
    visitChildren(node, scope, reading);

    return;
  }

  const binding = add(reading, name, scope, every);
  const members = membersOf(binding, scope);

  // Files that are no modules share their enums, and a nested one can go on in another part.
  members.isPartial = scope !== reading.top || !reading.isModule;

  const addMember = (member: Node) => {
    if (member.type === 'property_identifier') {
      reading.reachable.add(add(reading, member, members, value));
    }
  };

  for (const child of childrenOf(body)) {
    if (child.type === 'enum_assignment') {
      const [member, ...rest] = childrenOf(child);

      if (member) {
        addMember(member);
      }

      for (const part of rest) {
        reading.visit(part, members, reading);
      }
    } else {
      addMember(child);
    }
  }
};

export const visitNamespace: Visit = (node, scope, reading) => {
  const name = node.childForFieldName('name');
  const body = node.childForFieldName('body');
  const isNamed = name?.type === 'identifier';
  const binding = isNamed ? add(reading, name, scope, ['value', 'namespace']) : undefined;
  const members = binding ? membersOf(binding, scope) : openScope(scope);
  const inner = openScope(members, true);

  members.isPartial = true;

  const own = declaredBy(reading, inner, () => {
    if (body) {
      visitChildren(body, inner, reading);
    }
  });

  reach(reading, own);

  if (node.parent?.type === 'ambient_declaration') {
    publish(inner, own);
  }

  // It adds to a module elsewhere, so each name can have more parts there.
  for (const part of name?.type === 'string' ? own : []) {
    part.isUnclear = true;
  }
};

/** What code after `declare` says can be about other files. */
export const visitAmbient: Visit = (node, scope, reading) => {
  for (const child of childrenOf(node)) {
    const isGlobal = child.type === 'statement_block';
    const inner = isGlobal ? openScope(scope, true) : scope;

    const own = declaredBy(reading, inner, () => {
      if (isGlobal) {
        visitChildren(child, inner, reading);
      } else {
        reading.visit(child, inner, reading);
      }
    });

    if (isGlobal) {
      reach(reading, own);
    }
  }
};
