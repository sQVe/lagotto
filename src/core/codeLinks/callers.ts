import { Effect } from 'effect';

import { namesOfOwner } from './owners.ts';
import type { Owner } from './owners.ts';
import type { Place, Target } from './passed.ts';

/** A function on the way to a name, at the line where it uses the one before it. */
interface Step extends Place {
  readonly name: string;
  /** Whether the other version does not have it. */
  readonly isNew: boolean;
}

/** Who leads to a name that the other version does not have. */
export interface Callers {
  /** All that uses it, when that says enough. */
  readonly only?: 'tests' | 'nothing' | 'new';
  /** From what uses the name itself, up to the first that the other version has too. */
  readonly steps: readonly Step[];
  /** The name whose users the rules cannot tell, when the way ends there. */
  readonly lost?: string;
}

/** The version to tell new code from. */
export interface Compared<E, R> {
  /** Whether it declares one of these names, or without names has the file. Nothing when unsure. */
  readonly has: (
    path: string,
    names?: readonly string[],
  ) => Effect.Effect<boolean | undefined, E, R>;
  /** Puts places in the order that the reader goes through them. */
  readonly order: (a: Place, b: Place) => number;
}

interface Found {
  readonly uses: readonly Place[];
  readonly unknown: readonly Place[];
  readonly tooLong: number;
  readonly otherLanguages: number;
}

interface Caller {
  readonly place: Place;
  /** Nothing for code that runs when its file loads. */
  readonly owner: Owner | undefined;
  readonly name: string;
  readonly steps: readonly Step[];
}

/** Who uses some names of one owner, and what else is known of them. */
interface Users {
  readonly callers: readonly Caller[];
  readonly tests: number;
  /** Whether another file imports it or exports it again. */
  readonly isHandedOn: boolean;
  /** Whether no other place outside the tests can be a use too. */
  readonly isSure: boolean;
}

interface Project<E, R> {
  readonly ownerOf: (place: Place) => Effect.Effect<Owner | undefined, E, R>;
  /** The only properties that code takes of the name at a place, when it says which. */
  readonly takenAt: (place: Place) => Effect.Effect<readonly string[] | undefined, E, R>;
  /** The files that take all exports of the target's file at once. */
  readonly takenWhole: (target: Target) => Effect.Effect<readonly string[], E, R>;
  readonly findUses: (target: Target) => Effect.Effect<Found, E, R>;
}

/** Each look goes through the whole project. */
const mostLooks = 64;

export const isTest = (path: string): boolean =>
  /(?:^|\/)(?:__tests__|tests?)(?:\/)|\.(?:test|spec)\.[cm]?[jt]sx?$/u.test(path);

const keyOf = (path: string, owner: Owner | undefined) => path + '\0' + (owner?.name ?? '');

const isCertain = ({ unknown, tooLong, otherLanguages }: Found) =>
  tooLong + otherLanguages === 0 && unknown.every((place) => isTest(place.path));

/** What to say of a name that no code outside the tests uses. */
const describeUnused = (
  { tests, isHandedOn, isSure }: Users,
  { unknown }: Found,
  name: string,
): Callers | undefined => {
  // A test can use it in a way that the rules do not follow.
  const isUnclear = tests === 0 && unknown.length > 0;

  if (!isSure || isUnclear) {
    return { steps: [], lost: name };
  }

  return isHandedOn ? undefined : { only: tests > 0 ? 'tests' : 'nothing', steps: [] };
};

/** Goes from a new name to what uses it, and on to what uses that, by the shortest way. */
export const callersOf = <E, R>(
  { ownerOf, takenAt, takenWhole, findUses }: Project<E, R>,
  { has, order }: Compared<E, R>,
): ((target: Target, found: Found) => Effect.Effect<Callers | undefined, E, R>) => {
  /** Whether the code at a place takes something else from the same object. */
  const takesOther = Effect.fnUntraced(function* (place: Place, { part }: Owner) {
    const taken = part === undefined ? undefined : yield* takenAt(place);

    return part !== undefined && taken?.includes(part) === false;
  });

  /** Finds who uses some names of an owner, without that owner itself. */
  const readUsers = Effect.fnUntraced(function* (
    path: string,
    self: Owner,
    found: readonly Found[],
    steps: readonly Step[],
  ): Effect.fn.Return<Users, E, R> {
    const callers = new Map<string, Caller>();
    const uses = found.flatMap((one) => one.uses).toSorted(order);
    const places = uses.filter((place) => !isTest(place.path));
    let isHandedOn = false;

    for (const place of places) {
      const owner = yield* ownerOf(place);
      const key = keyOf(place.path, owner);

      if (yield* takesOther(place, self)) {
        continue;
      }

      if (owner?.handsOn === true) {
        isHandedOn ||= place.path !== path;
      } else if (key !== keyOf(path, self) && !callers.has(key)) {
        const name = owner?.name ?? place.path.slice(place.path.lastIndexOf('/') + 1);

        callers.set(key, { place, owner, name, steps });
      }
    }

    return {
      callers: [...callers.values()],
      tests: uses.length - places.length,
      isHandedOn,
      isSure: found.every(isCertain),
    };
  });

  /** Adds each caller to its way, and tells those that were there before from those that are new. */
  const compare = Effect.fnUntraced(function* (level: readonly Caller[]) {
    const there: Caller[] = [];
    const added: Caller[] = [];
    let unclear: Caller | undefined;

    for (const caller of level) {
      const { place, owner, name } = caller;
      const isThere = yield* has(place.path, owner && namesOfOwner(owner));

      if (isThere === undefined) {
        unclear = caller;

        continue;
      }

      const steps = [...caller.steps, { ...place, name, isNew: !isThere }];

      (isThere ? there : added).push({ ...caller, steps });
    }

    const [nearest] = there.toSorted((a, b) => order(a.place, b.place));

    return { nearest, added, unclear };
  });

  /** Nothing calls code that runs when its file loads, and what calls a method is not known. */
  const follow = Effect.fnUntraced(function* ({ place: { path }, owner, steps }: Caller) {
    if (!owner) {
      return { callers: [], isSure: true };
    }

    const found = yield* Effect.forEach(owner.bindings, (binding) => findUses({ path, binding }));
    const { callers, isSure } = yield* readUsers(path, owner, found, steps);

    return { callers, isSure: isSure && found.length > 0 };
  });

  /** Goes one step on from each new caller, also to callers that were seen before. */
  const followEach = Effect.fnUntraced(function* (added: readonly Caller[], looks: number) {
    const callers: Caller[] = [];
    let lost = added[looks];

    for (const caller of added.slice(0, looks)) {
      const users = yield* follow(caller);

      callers.push(...users.callers);
      lost = users.isSure ? lost : caller;
    }

    return { callers, lost };
  });

  /** Whether code outside the tests can use one of these in a way that the rules do not see. */
  const canHideUses = Effect.fnUntraced(function* (targets: readonly Target[]) {
    for (const target of targets) {
      if ((yield* takenWhole(target)).some((path) => !isTest(path))) {
        return true;
      }
    }

    return false;
  });

  /** Goes on level by level, so that the first code from before is the nearest. */
  const goOn = Effect.fnUntraced(function* (
    level: readonly Caller[],
    seen: ReadonlySet<string>,
    followed: readonly Target[],
    lost: Callers | undefined,
  ): Effect.fn.Return<Callers, E, R> {
    const { nearest, added, unclear } = yield* compare(level);

    if (nearest) {
      return { steps: nearest.steps };
    }

    const next = yield* followEach(added, Math.max(0, mostLooks - followed.length));
    const end = next.lost ?? unclear;
    const lostNow = end ? { steps: end.steps, lost: end.name } : lost;
    const fresh = new Map<string, Caller>();

    const targets = added.flatMap(({ place: { path }, owner }) =>
      (owner?.bindings ?? []).map((binding) => ({ path, binding })),
    );

    const looked = [...followed, ...targets];

    for (const caller of next.callers) {
      const key = keyOf(caller.place.path, caller.owner);

      if (!seen.has(key) && !fresh.has(key)) {
        fresh.set(key, caller);
      }
    }

    if (fresh.size > 0) {
      return yield* goOn([...fresh.values()], new Set([...seen, ...fresh.keys()]), looked, lostNow);
    }

    if (lostNow) {
      return lostNow;
    }

    const [asked] = looked;
    const isHidden = yield* canHideUses(looked);

    return asked && isHidden ? { steps: [], lost: asked.binding.name } : { only: 'new', steps: [] };
  });

  const findUnused = Effect.fnUntraced(function* (target: Target, users: Users, found: Found) {
    const { name } = target.binding;
    const unused = describeUnused(users, found, name);
    const taking = unused?.only === undefined ? [] : yield* takenWhole(target);
    const isHidden = taking.some((file) => unused?.only === 'nothing' || !isTest(file));

    return isHidden ? { steps: [], lost: name } : unused;
  });

  return Effect.fnUntraced(function* (target, found) {
    const { path, binding } = target;
    const [definition] = binding.definitions;
    const self = definition && (yield* ownerOf({ path, ...definition }));

    if (self?.bindings.includes(binding) !== true || isTest(path)) {
      return undefined;
    }

    // Another name of the same declaration can be older.
    const known = self.bindings.length > 1 ? [binding.name] : [self.name];

    if ((yield* has(path, known)) !== false) {
      return undefined;
    }

    const first = yield* readUsers(path, self, [found], []);

    if (first.callers.length === 0) {
      return yield* findUnused(target, first, found);
    }

    const { nearest, unclear } = yield* compare(first.callers);

    // The list of uses already has the code from before, or nothing can be called new.
    if (nearest ?? unclear) {
      return undefined;
    }

    const keys = first.callers.map(({ place, owner }) => keyOf(place.path, owner));
    const lost = first.isSure ? undefined : { steps: [], lost: binding.name };

    return yield* goOn(first.callers, new Set([keyOf(path, self), ...keys]), [target], lost);
  });
};
