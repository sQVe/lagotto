/** Adds something to a list, or takes it away when it is there. */
export const toggle = <T>(all: readonly T[], one: T): readonly T[] =>
  all.includes(one) ? all.filter((other) => other !== one) : [...all, one];
