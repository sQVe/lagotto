import type { Expression, Parameter } from './arguments.ts';
import type { Argument, Slot } from './mutations.ts';

/** Where a name is: its line from 1, and its characters in that line from 0 to before the end. */
export interface Position {
  readonly line: number;
  readonly start: number;
  readonly end: number;
}

/** A name of another module. `*` stands for all of its names. */
export interface Imported {
  readonly from: string;
  readonly name: string;
}

/** A namespace is what can stand before the dot in the name of a type. */
export type Meaning = 'value' | 'type' | 'namespace';

/** What a name stands for in one scope. A value and a type of the same name are one binding. */
export interface Binding {
  readonly name: string;
  readonly meanings: Set<Meaning>;
  readonly definitions: Position[];
  imported?: Imported;
  parameter?: Parameter | 'unknown';
  source?: Expression;
  result?: Expression;
  reassigned?: boolean;
  propertiesChanged?: boolean;
  slots?: Slot[];
  supplied?: Argument[];
  /** Where the parts of a namespace or an enum find each other's names. */
  members?: Scope;
  /** Whether it can be more than one thing, or have parts elsewhere. */
  isUnclear?: boolean;
}

export interface Scope {
  readonly parent: Scope | undefined;
  readonly bindings: Map<string, Binding>;
  /** Whether `var` declares its names here. */
  readonly isFunction: boolean;
  /** Whether `infer` declares its names here. */
  isCondition: boolean;
  /** The scope of the parameters, for the body of a function. A `var` can be one of them. */
  readonly parameters: Scope | undefined;
  /** Whether code that is not here can declare more names in it. */
  isPartial?: boolean;
}

export const openScope = (parent?: Scope, isFunction = false, parameters?: Scope): Scope => ({
  parent,
  bindings: new Map(),
  isFunction,
  isCondition: false,
  parameters,
});

export const functionScopeOf = (scope: Scope): Scope =>
  scope.isFunction || !scope.parent ? scope : functionScopeOf(scope.parent);

export const declare = (
  { bindings, parameters }: Scope,
  name: string,
  position: Position,
  meanings: readonly Meaning[],
): Binding => {
  const parameter = parameters?.bindings.get(name);
  const isParameter = parameter?.meanings.has('value') === true && meanings.includes('value');
  const known = isParameter ? parameter : bindings.get(name);
  const binding = known ?? { name, meanings: new Set(), definitions: [] };

  meanings.forEach((meaning) => binding.meanings.add(meaning));
  binding.definitions.push(position);

  // An import can bring a type beside a value of this file, and nothing says which.
  if (known?.imported) {
    known.isUnclear = true;
  }

  if (!isParameter) {
    bindings.set(name, binding);
  }

  return binding;
};

/** Finds what a name stands for. A value does not hide a type of the same name, or the reverse. */
export const lookUp = (
  scope: Scope | undefined,
  name: string,
  meanings: readonly Meaning[],
): Binding | undefined => {
  for (let place = scope; place; place = place.parent) {
    const binding = place.bindings.get(name);

    if (binding && meanings.some((meaning) => binding.meanings.has(meaning))) {
      return binding;
    }

    // Another part can hold the name, and it would come before one further out.
    if (place.isPartial === true) {
      return undefined;
    }
  }

  return undefined;
};
