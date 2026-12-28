import { Effect } from 'effect';

import { hasRules, longestText } from './languages.ts';
import { moduleFile } from './modules.ts';
import { namesIn } from './names.ts';
import type { FileNames, Name } from './names.ts';
import { treeReader } from './parser.ts';
import { passedName } from './passed.ts';
import type { Target, Place, Call, Stop } from './passed.ts';
import { assigned } from './reading.ts';
import type { Link } from './reading.ts';
import type { Binding, Imported } from './scopes.ts';

/** The files of one version of a repository. */
export interface Sources<E, R> {
  readonly has: (path: string) => boolean;
  /** Answers nothing for a file that is too long to hold. */
  readonly read: (path: string) => Effect.Effect<string | undefined, E, R>;
  /** Gets files ready to read, all at once. Reading them one by one is slow. */
  readonly prepare: (paths: readonly string[]) => Effect.Effect<void, E, R>;
  /** Lists the files that hold one of these texts, in the order to show them. */
  readonly containing: (texts: readonly string[]) => Effect.Effect<readonly string[], E, R>;
  /** Counts the files in languages without rules that hold one of these words. */
  readonly countOthers: (words: readonly string[]) => Effect.Effect<number, E, R>;
}

interface NameLinks {
  readonly passedIn?: Place;
  readonly stopped?: Stop;
  readonly name: string;
  /** Where it is defined. Empty when the rules cannot tell. */
  readonly definitions: readonly Place[];
  /** The module it comes from, when the rules do not reach that. The definition is the import. */
  readonly from?: string;
  /** The other places that lead to the same definition. */
  readonly uses: readonly Place[];
  /** Places with the same name for which the rules cannot tell what they lead to. */
  readonly unknown: readonly Place[];
  /** How many files hold the name, or an import that can lead to it, but are too long to read. */
  readonly tooLong: number;
  /** How many files in languages without rules hold the name, or an import that can lead to it. */
  readonly otherLanguages: number;
}

interface CodeLinks<E, R> {
  /** Finds what the name at a character of a line leads to, or nothing where there is no name. */
  readonly find: (
    path: string,
    line: number,
    character: number,
  ) => Effect.Effect<NameLinks | undefined, E, R>;
}

type Follow<E, R> = (
  path: string,
  link: Link,
  seen?: ReadonlySet<string>,
) => Effect.Effect<Target | undefined, E, R>;

/** What can lead to a target: names in its own file, also a property anywhere, or any name. */
type Reach = 'inside' | 'held' | 'open';

const noNames: FileNames = {
  names: [],
  exports: new Map(),
  stars: [],
  reachable: new Set(),
  held: new Set(),
};

const isDefinition = ({ path, binding }: Target, place: Place) =>
  path === place.path &&
  binding.definitions.some(({ line, start }) => line === place.line && start === place.start);

/** Whether the target is what the code asks for. A type can have the name of a value. */
const suits = ({ from, binding }: Target, meaning: Name['meaning']) =>
  from !== undefined || meaning === undefined || binding.meanings.has(meaning);

/** Whether a name can still lead to the target by a way that the rules do not follow. */
const isOpen = (
  { isMember, link }: Name,
  other: Target | undefined,
  reach: Reach,
  isOwnFile: boolean,
) => {
  if (reach === 'inside') {
    return !other && !isMember;
  }

  // A member of a module that was imported whole is a name of that module, and no other property.
  const isProperty = isMember && !(link && 'imported' in link);

  if (reach === 'held') {
    const isUnsure = isOwnFile && !other;

    return isProperty || isUnsure;
  }

  return !other || other.from !== undefined || isProperty;
};

const stemOf = (file: string) => file.replace(/(?:\.d)?\.[cm]?[jt]sx?$/u, '');

const defaultFrom = (link: Link | undefined) => {
  if (!link) {
    return undefined;
  }

  const imported = 'binding' in link ? link.binding.imported : link.imported;

  return imported?.name === 'default' ? imported.from : undefined;
};

/**
 * What a file can write to import from this one. An import gives a default a name of its own, so
 * looking for the name does not find it.
 */
const importsOf = (path: string) => {
  const parts = path.split('/');
  const file = stemOf(parts.pop() ?? '');
  const folder = parts.pop();

  if (file !== 'index') {
    return [file];
  }

  // Dots alone can stand for the folder of an index file.
  return [file, ...(folder === undefined ? [] : [folder]), `.'`, `."`, `/'`, `/"`];
};

const importOf = (link: Link) => ('binding' in link ? link.binding.imported : link.imported);

const throughStars = (exports: FileNames['exports'], name: string) =>
  !exports.has(name) && name !== 'default' && name !== assigned;

/** What a module assigns to its exports is all of it, and its default. */
const takesAssignment = (name: string) => name === '*' || name === 'default';

const hasAssignment = ({ exports }: FileNames) => exports.has(assigned) && !exports.has('default');

/** A search result needs every link. A file on the way needs only the export we came for. */
const importsIn = (file: FileNames, name?: string): readonly Imported[] => {
  const { names, exports, stars } = file;

  if (name === undefined) {
    const links = [...names.map(({ link }) => link), exports.get('default'), exports.get(assigned)];

    return links.flatMap((link) => (link && importOf(link)) ?? []);
  }

  const wanted = takesAssignment(name) && hasAssignment(file) ? assigned : name;

  if (wanted === '*') {
    return [];
  }

  if (throughStars(exports, wanted)) {
    return stars.map((from) => ({ from, name: wanted }));
  }

  const link = exports.get(wanted);
  const imported = link && importOf(link);

  return imported ? [imported] : [];
};

/** Follows links through the files that pass them on. */
const follower = <E, R>(
  has: Sources<E, R>['has'],
  readNames: (path: string) => Effect.Effect<FileNames, E, R>,
): Follow<E, R> => {
  const findExport = Effect.fnUntraced(function* (
    path: string,
    name: string,
    seen: ReadonlySet<string>,
  ): Effect.fn.Return<Target | undefined, E, R> {
    const key = path + '\0' + name;

    // Files can export from each other in a circle.
    if (seen.has(key)) {
      return undefined;
    }

    const passed = new Set([...seen, key]);
    const { exports, stars } = yield* readNames(path);
    const link = exports.get(name);

    if (!throughStars(exports, name)) {
      return link && (yield* follow(path, link, passed));
    }

    const targets = new Map<Binding, Target>();

    for (const star of stars) {
      const file = moduleFile(path, star, has);
      const target = file === undefined ? undefined : yield* findExport(file, name, passed);

      if (target) {
        targets.set(target.binding, target);
      }
    }

    const [target] = targets.values();

    // JavaScript exports neither of two names that are the same.
    return targets.size === 1 ? target : undefined;
  });

  const follow: Follow<E, R> = Effect.fnUntraced(function* (
    path: string,
    link: Link,
    seen: ReadonlySet<string> = new Set(),
  ) {
    const own = 'binding' in link ? { path, binding: link.binding } : undefined;
    const imported = importOf(link);

    if (!imported) {
      return own;
    }

    const { from, name } = imported;
    const file = moduleFile(path, from, has);

    const isAssigned =
      file !== undefined && takesAssignment(name) && hasAssignment(yield* readNames(file));

    if (name === '*' && !isAssigned) {
      return own;
    }

    const wanted = isAssigned ? assigned : name;
    const target = file === undefined ? undefined : yield* findExport(file, wanted, seen);

    return target ?? (own && { ...own, from });
  });

  return follow;
};

/** Links the names of a repository by the rules for scopes and relative imports. */
export const codeLinks = Effect.fn('codeLinks')(function* <E, R>({
  has,
  read,
  prepare,
  containing,
  countOthers,
}: Sources<E, R>): Effect.fn.Return<CodeLinks<E, R>> {
  const readTree = yield* treeReader();
  const known = new Map<string, FileNames>();
  const tooLong = new Set<string>();

  const readNames = Effect.fnUntraced(function* (path: string) {
    const names = known.get(path);

    if (names || !hasRules(path)) {
      return names ?? noNames;
    }

    const text = yield* read(path);
    const isTooLong = text === undefined || text.length > longestText;
    const found = isTooLong ? undefined : yield* readTree(path, text, namesIn);

    if (isTooLong) {
      tooLong.add(path);
    }

    // Two lookups can read a file at the same time. They compare names by identity, so share one set.
    const kept = known.get(path) ?? found ?? noNames;

    known.set(path, kept);

    return kept;
  });

  const follow = follower(has, readNames);

  /** Read one step of imports at a time, following each exported name only once. */
  const readAhead = Effect.fnUntraced(function* (paths: readonly string[]) {
    const seen = new Set<string>();
    let pending: { path: string; name?: string }[] = paths.map((path) => ({ path }));

    const enqueue = (path: string, { from, name }: Imported) => {
      const next = moduleFile(path, from, has);

      if (next === undefined || !hasRules(next)) {
        return;
      }

      const key = next + '\0' + name;

      if (!seen.has(key)) {
        seen.add(key);
        pending.push({ path: next, name });
      }
    };

    while (pending.length > 0) {
      const batch = pending;
      const files = new Set(batch.map(({ path }) => path));

      pending = [];
      yield* prepare([...files].filter((path) => !known.has(path)));

      for (const { path, name } of batch) {
        const file = yield* readNames(path);

        for (const imported of importsIn(file, name)) {
          enqueue(path, imported);
        }
      }
    }
  });

  const targetOf = Effect.fnUntraced(function* (path: string, { link, meaning }: Name) {
    const target = link && (yield* follow(path, link));

    return target && suits(target, meaning) ? target : undefined;
  });

  const reachOf = Effect.fnUntraced(function* ({
    path,
    binding,
    from,
  }: Target): Effect.fn.Return<Reach, E, R> {
    const { reachable, held } = yield* readNames(path);

    if (from === undefined && !reachable.has(binding)) {
      return 'inside';
    }

    return held.has(binding) ? 'held' : 'open';
  });

  /** Whether an import of a file can lead to the target by any name. */
  const isDefaultOf = Effect.fnUntraced(function* (path: string, target: Target) {
    const { exports } = yield* readNames(path);

    for (const link of [exports.get('default'), exports.get(assigned)]) {
      const found = link && (yield* follow(path, link));

      if (found?.binding === target.binding) {
        return true;
      }
    }

    return false;
  });

  /** Whether a place defines what a name may lead to, so that a look from there lists that name. */
  const mayDefine = Effect.fnUntraced(function* (
    place: Place,
    target: Target | undefined,
    asked: string,
    name: Name,
  ) {
    if (!target || !isDefinition(target, place)) {
      return false;
    }

    const reach = yield* reachOf(target);
    const isOwnFile = asked === target.path;
    const isReached = isOwnFile || reach !== 'inside';

    return isReached && isOpen(name, undefined, reach, isOwnFile);
  });

  const findPlaces = Effect.fnUntraced(function* (
    asked: string,
    name: Name,
    target: Target | undefined,
    inspect?: (path: string, written: Name) => void,
  ) {
    const uses: Place[] = [];
    const unlinked: { readonly text: string; readonly place: Place }[] = [];
    const defaults: { readonly file: string; readonly text: string; readonly place: Place }[] = [];
    const looked = new Set<string>();
    /** An import or an export can give the target more names. */
    const names = new Set([name.text, target?.binding.name ?? name.text]);
    const imports = new Set<string>();
    const reach = target ? yield* reachOf(target) : 'open';

    const isPossible = Effect.fnUntraced(function* (
      written: Name,
      place: Place,
      other: Target | undefined,
    ) {
      if (isOpen(written, other, reach, place.path === target?.path)) {
        return true;
      }

      const isDefinitionOpen = !target && written.text === name.text;

      return isDefinitionOpen && (yield* mayDefine(place, other, asked, name));
    });

    const notePossible = ({ text, link }: Name, place: Place) => {
      const from = defaultFrom(link);

      if (from === undefined || !target || target.from !== undefined) {
        unlinked.push({ text, place });

        return;
      }

      if (from.includes('/') || from.startsWith('#') || /^\.{1,2}$/u.test(from)) {
        const file = from.split('/').at(-1) ?? '';

        defaults.push({ file: stemOf(file.replace(/^#/u, '')), text, place });
      }
    };

    const lookIn = Effect.fnUntraced(function* (path: string) {
      const found = yield* readNames(path);

      for (const written of found.names) {
        const { text, line, start, end } = written;
        const place = { path, line, start, end };
        const other = yield* targetOf(path, written);
        const leadsThere = target !== undefined && other?.binding === target.binding;

        if (leadsThere) {
          names.add(text);
        } else if (yield* isPossible(written, place, other)) {
          notePossible(written, place);
        }

        if (leadsThere && !isDefinition(target, place)) {
          inspect?.(path, written);
          uses.push(place);
        }
      }

      if (target && (yield* isDefaultOf(path, target))) {
        for (const text of importsOf(path)) {
          imports.add(text);
        }
      }
    });

    if (target) {
      looked.add(target.path);
      yield* readAhead([target.path]);
      yield* lookIn(target.path);
    }

    let isDone = reach === 'inside';

    // Each round can tell of more names to look for.
    while (!isDone) {
      const files = yield* containing([...names, ...imports]);
      const left = files.filter((path) => !looked.has(path));

      yield* readAhead(left);

      for (const path of left) {
        looked.add(path);
        yield* lookIn(path);
      }

      isDone = left.length === 0;
    }

    const otherLanguages = reach === 'inside' ? 0 : yield* countOthers([...names, ...imports]);
    const unknown = unlinked.flatMap(({ text, place }) => (names.has(text) ? [place] : []));

    // A later file can re-export the target as its default.
    for (const { file, text, place } of defaults) {
      if (names.has(text) || imports.has(file)) {
        unknown.push(place);
      }
    }

    return {
      uses,
      unknown,
      tooLong: Array.from(looked).filter((path) => tooLong.has(path)).length,
      otherLanguages,
    };
  });

  const passed = passedName(
    follow,
    Effect.fnUntraced(function* (owner: Target) {
      const { path, binding } = owner;

      if (binding.reassigned === true || binding.definitions.length !== 1) {
        return undefined;
      }

      const calls: Call[] = [];
      const indirect: Name[] = [];
      const test = /(?:^|\/)(?:__tests__|tests?)(?:\/)|\.(?:test|spec)\.[cm]?[jt]sx?$/u;

      const inspect = (file: string, written: Name) => {
        if (test.test(file)) {
          return;
        }

        if (written.arguments) {
          calls.push({ path: file, args: written.arguments });
        } else if (written.indirect === true) {
          indirect.push(written);
        }
      };

      const file = yield* readNames(path);
      const name = file.names.find((item) => isDefinition(owner, { path, ...item }));

      if (!name) {
        return undefined;
      }

      const places = yield* findPlaces(path, name, owner, inspect);
      const unknown = places.unknown.some((place) => !test.test(place.path));

      if (indirect.length > 0 || unknown || places.tooLong + places.otherLanguages > 0) {
        return undefined;
      }

      return calls;
    }),
  );

  const find = Effect.fn('find')(function* (path: string, line: number, character: number) {
    const { names } = yield* readNames(path);

    const name = names.find(
      (place) => place.line === line && place.start <= character && character < place.end,
    );

    if (!name) {
      return undefined;
    }

    const target = yield* targetOf(path, name);
    const places = yield* findPlaces(path, name, target);
    const trace = target?.binding.parameter !== undefined ? yield* passed(target) : undefined;

    if (trace && 'definition' in trace) {
      return {
        name: name.text,
        definitions: [trace.definition],
        passedIn: trace.passedIn,
        ...places,
      };
    }

    const definitions = target?.binding.definitions ?? [];
    const from = target?.from;

    return {
      name: name.text,
      ...(trace && { stopped: trace.stopped }),
      definitions: definitions.map(({ line: at, start, end }) => ({
        path: target?.path ?? path,
        line: at,
        start,
        end,
      })),
      ...(from === undefined ? {} : { from }),
      ...places,
    };
  });

  return { find };
});
