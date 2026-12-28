import type { Expression } from './arguments.ts';
import type { Name } from './names.ts';
import type { Binding } from './scopes.ts';

export interface Slot {
  binding: Binding;
  index: number;
  rest: boolean;
}

export interface Argument {
  callee: Name;
  index: number;
  field?: string;
  member?: string;
}

const properties = (value: Extract<Expression, { fields: unknown }>, use: Argument) => {
  const { member, ...argument } = use;

  return value.fields.flatMap((field) => {
    if (!('value' in field)) {
      return [];
    }

    if (member !== undefined) {
      return member === field.key ? [{ value: field.value, use: argument }] : [];
    }

    return [{ value: field.value, use: { ...argument, field: argument.field ?? field.key } }];
  });
};

const sources = (binding: Binding, mutable: ReadonlyMap<Binding, Expression[]>) => [
  binding.source,
  ...(mutable.get(binding) ?? []),
];

export const recordArgument = (
  argument: Expression,
  location: Argument,
  mutable: ReadonlyMap<Binding, Expression[]>,
): void => {
  const pending = [{ value: argument, use: location }];
  const seen = new Set<Binding>();

  while (pending.length > 0) {
    const item = pending.pop();

    if (!item?.value) {
      continue;
    }

    const { value, use } = item;

    if ('fields' in value) {
      pending.push(...properties(value, use));
    } else if ('object' in value) {
      pending.push({ value: value.object, use: { ...use, member: value.key } });
    } else if ('link' in value && 'binding' in value.link) {
      const { binding } = value.link;

      binding.supplied ??= [];
      binding.supplied.push(use);

      if (!seen.has(binding)) {
        seen.add(binding);
        const inputs = sources(binding, mutable).map((source) => ({ value: source, use }));

        pending.push(...inputs);
      }
    }
  }
};

export const invalidate = (
  changed: Set<Binding>,
  mutable: ReadonlyMap<Binding, Expression[]>,
): void => {
  const pending: Expression[] = [];

  for (const binding of changed) {
    binding.propertiesChanged = true;
    pending.push(...sources(binding, mutable));

    while (pending.length > 0) {
      const value = pending.pop();

      if (!value) {
        continue;
      }

      if ('object' in value) {
        pending.push(value.object);
      } else if ('link' in value && 'binding' in value.link) {
        changed.add(value.link.binding);
      } else if ('fields' in value) {
        pending.push(
          ...value.fields.map((field) => ('value' in field ? field.value : field.spread)),
        );
      }
    }
  }
};

export const receives = (slot: Slot, use: Argument, key: string | undefined): boolean => {
  const matches = slot.rest ? use.index >= slot.index : use.index === slot.index;
  const part = slot.binding.parameter;

  if (!matches || part === 'unknown') {
    return matches;
  }

  return !part || part.key === (use.field ?? key);
};
