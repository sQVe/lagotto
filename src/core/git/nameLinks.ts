import type { Buffer } from 'node:buffer';

import { Effect } from 'effect';
import type { FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import { codeLinks } from '../codeLinks/codeLinks.ts';
import {
  canEmbed,
  embeddingFiles,
  hasRules,
  longestText,
  ruledFiles,
} from '../codeLinks/languages.ts';
import { matchLimit, ReviewError } from '../review.ts';
import type { NameAt, NamedPlace, NamePlaces, Side } from '../review.ts';
import { excerptOf } from './pages/diffText.ts';
import type { Entry } from './pages/pages.ts';
import { execute } from './run.ts';

type Services = ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem;

type Read<A> = Effect.Effect<A, ReviewError, Services>;

type SideName = typeof Side.Type;

type Links = Effect.Success<ReturnType<typeof codeLinks<ReviewError, Services>>>;

type Found = NonNullable<Effect.Success<ReturnType<Links['find']>>>;

type Place = Found['uses'][number];

type Callers = NonNullable<Found['callers']>;

/** One version of the project: its files outside the review, and those of the review. */
interface Version {
  readonly links: Links;
  readonly changed: ReadonlyMap<string, number>;
  readonly read: (path: string) => Read<string | undefined>;
}

/** Git writes them at once and all stay in memory for a moment, so this counts their bytes. */
const readAtOnce = 16_777_216;

const newline = 10;

/** A dollar sign can introduce a Svelte store read, so it leaves the name separate. */
const wordsPattern = (words: readonly string[]) => {
  const written = words.map((word) => word.replace(/[\\^$.*+?()[\]{}|/]/gu, String.raw`\$&`));

  return new RegExp(
    String.raw`(?<!\p{ID_Continue})(?:${written.join('|')})(?!\p{ID_Continue})`,
    'u',
  );
};

/** Reads what `git cat-file --batch` writes, in the order that it was asked in. */
const textsIn = (bytes: Buffer): readonly string[] => {
  const texts: string[] = [];

  for (let at = 0; at < bytes.length;) {
    const start = bytes.indexOf(newline, at) + 1;
    // The name of the content, its kind and its size.
    const header = bytes.toString('latin1', at, start);
    const size = Number(header.slice(header.lastIndexOf(' ')));
    const end = start + size;

    // A missing object has no size.
    if (start === 0 || Number.isNaN(size)) {
      break;
    }

    texts.push(bytes.toString('utf8', start, end));
    at = end + 1;
  }

  return texts;
};

/**
 * Links names in the version that the review compares with and in the one that it shows. Neither
 * reads the working tree, so a later edit cannot reach an open review.
 */
export const nameLinks = ({
  root,
  base,
  files,
  listUnchanged,
  readVersions,
}: {
  readonly root: string;
  readonly base: string;
  readonly files: readonly Pick<Entry, 'path' | 'status' | 'from'>[];
  /** The other files of the project, with the names that Git has for their content. */
  readonly listUnchanged: Read<ReadonlyMap<string, string>>;
  readonly readVersions: (
    index: number,
  ) => Read<{ readonly old: readonly string[]; readonly new: readonly string[] }>;
}): ((asked: typeof NameAt.Type) => Read<typeof NamePlaces.Type | undefined>) => {
  const versions = new Map<SideName, Version>();
  /** Files outside the review are the same in both versions. */
  const unchangedTexts = new Map<string, string | undefined>();
  const changedTexts = new Map<number, Readonly<Record<SideName, string>>>();

  const readObjects = Effect.fnUntraced(function* (objects: readonly string[]) {
    const { code, bytes } = yield* execute(
      root,
      ['cat-file', '--batch'],
      objects.join('\n') + '\n',
    );

    const texts = textsIn(bytes);

    if (code !== 0 || texts.length !== objects.length) {
      return yield* new ReviewError({ message: 'Git could not read the files of the base.' });
    }

    return texts;
  });

  const readSizes = Effect.fnUntraced(function* (objects: readonly string[]) {
    if (objects.length === 0) {
      return [];
    }

    const { code, output } = yield* execute(
      root,
      ['cat-file', '--batch-check=%(objectsize)'],
      objects.join('\n') + '\n',
    );

    const sizes = output.trimEnd().split('\n').map(Number);

    if (code !== 0 || sizes.length !== objects.length) {
      return yield* new ReviewError({ message: 'Git could not read the files of the base.' });
    }

    return sizes;
  });

  const readTexts = Effect.fnUntraced(function* (
    paths: readonly string[],
    objects: ReadonlyMap<string, string>,
  ) {
    const left = paths.flatMap((path) => {
      const object = unchangedTexts.has(path) ? undefined : objects.get(path);

      return object === undefined ? [] : [{ path, object }];
    });

    const sizes = yield* readSizes(left.map(({ object }) => object));
    const batches: (typeof left)[] = [];
    let room = 0;

    for (const [place, file] of left.entries()) {
      const size = sizes[place] ?? 0;

      if (size > longestText) {
        unchangedTexts.set(file.path, undefined);

        continue;
      }

      const batch = size <= room ? batches.at(-1) : undefined;

      if (batch) {
        batch.push(file);
        room -= size;
      } else {
        batches.push([file]);
        room = readAtOnce - size;
      }
    }

    for (const batch of batches) {
      const texts = yield* readObjects(batch.map(({ object }) => object));

      for (const [place, { path }] of batch.entries()) {
        unchangedTexts.set(path, texts[place] ?? '');
      }
    }
  });

  const readChanged = Effect.fnUntraced(function* (index: number) {
    const texts = changedTexts.get(index);

    if (texts) {
      return texts;
    }

    const lines = yield* readVersions(index);
    const both = { before: lines.old.join('\n'), after: lines.new.join('\n') };

    changedTexts.set(index, both);

    return both;
  });

  /** Lists the files in the base, of these kinds, that hold one of these texts. */
  const searchBase = Effect.fnUntraced(function* (
    texts: readonly string[],
    kinds: readonly string[],
    words?: RegExp,
  ) {
    if (texts.length === 0) {
      return [];
    }

    const options = ['--no-color', '-z', '-F', '--text', '--no-recurse-submodules'];

    const format = words
      ? ['-H', '--no-line-number', '--no-column', '--no-heading', '--no-break']
      : ['-l'];

    // The names of many files can be too long for a command.
    const { code, output } = yield* execute(
      root,
      ['grep', ...options, ...format, '-f', '-', base, '--', ...kinds],
      texts.join('\n') + '\n',
    );

    // Git answers 1 when nothing matches.
    if (code > 1) {
      return yield* new ReviewError({ message: 'Git could not search the base.' });
    }

    if (!words) {
      return output.split('\0').map((line) => line.slice(base.length + 1));
    }

    // Git's word boundaries depend on the locale. Check matching lines with the same rules as edits.
    const found = new Set<string>();

    for (let at = 0; at < output.length;) {
      const separator = output.indexOf('\0', at);
      const end = output.indexOf('\n', separator + 1);

      if (separator === -1 || end === -1) {
        return yield* new ReviewError({ message: 'Git could not search the base.' });
      }

      const path = output.slice(at + base.length + 1, separator);

      if (!found.has(path) && words.test(output.slice(separator + 1, end))) {
        found.add(path);
      }

      at = end + 1;
    }

    return [...found];
  });

  /** The order of the review, with the files outside it last. */
  const orderIn = (changed: Version['changed']) => {
    const rankOf = (path: string) => changed.get(path) ?? files.length;

    const byPath = (a: string, b: string) => rankOf(a) - rankOf(b) || Number(a > b) - Number(a < b);

    return (a: Place, b: Place) => byPath(a.path, b.path) || a.line - b.line || a.start - b.start;
  };

  const pathIn = (side: SideName, { path, status, from }: (typeof files)[number]) => {
    if (side === 'after') {
      return status === 'D' ? undefined : path;
    }

    return status === 'A' || status === '?' ? undefined : (from ?? path);
  };

  const open = Effect.fnUntraced(function* (
    side: SideName,
  ): Effect.fn.Return<Version, ReviewError, Services> {
    const known = versions.get(side);

    if (known) {
      return known;
    }

    const objects = yield* listUnchanged;

    const changed = new Map(
      files.flatMap((file, index) => {
        const path = pathIn(side, file);

        return path === undefined ? [] : [[path, index] as const];
      }),
    );

    const read = Effect.fnUntraced(function* (path: string) {
      const index = changed.get(path);

      // Lets the host answer others between two files.
      yield* Effect.yieldNow;

      if (index !== undefined) {
        return (yield* readChanged(index))[side];
      }

      yield* readTexts([path], objects);

      return unchangedTexts.get(path);
    });

    const prepare = (paths: readonly string[]) =>
      readTexts(
        paths.filter((path) => !changed.has(path)),
        objects,
      );

    const containing = Effect.fnUntraced(function* (texts: readonly string[]) {
      const own: string[] = [];

      for (const path of changed.keys()) {
        if (hasRules(path)) {
          const text = yield* read(path);

          if (text !== undefined && texts.some((part) => text.includes(part))) {
            own.push(path);
          }
        }
      }

      const others = (yield* searchBase(texts, ruledFiles)).filter((path) => objects.has(path));

      yield* readTexts(others, objects);

      return [...own, ...others];
    });

    const hasOthers = [...changed.keys(), ...objects.keys()].some(canEmbed);

    const countOthers = Effect.fnUntraced(function* (words: readonly string[]) {
      if (!hasOthers) {
        return 0;
      }

      const written = wordsPattern(words);
      let count = 0;

      for (const path of changed.keys()) {
        const text = canEmbed(path) ? yield* read(path) : undefined;

        if (text !== undefined && written.test(text)) {
          count++;
        }
      }

      const found = yield* searchBase(words, embeddingFiles, written);

      return count + found.filter((path) => objects.has(path)).length;
    });

    const has = (path: string) => changed.has(path) || objects.has(path);

    const links = yield* codeLinks({
      has,
      read,
      prepare,
      containing,
      countOthers,
      ...(side === 'after' && { compared: { has: isInBase, order: orderIn(changed) } }),
    });

    const version = { links, changed, read };

    versions.set(side, version);

    return version;
  });

  /** Whether the base has a file of the new version, or what that declares under one of these names. */
  const isInBase = Effect.fnUntraced(function* (path: string, names?: readonly string[]) {
    const index = (yield* open('after')).changed.get(path);
    const file = index === undefined ? undefined : files[index];

    if (!file) {
      return true;
    }

    const { links, changed } = yield* open('before');
    // A file that Git no longer tracks is deleted and new at once.
    const old = pathIn('before', file) ?? (changed.has(path) ? path : undefined);

    if (old === undefined || names === undefined) {
      return old !== undefined;
    }

    return yield* links.declares(old, names);
  });

  const list = Effect.fnUntraced(function* (
    { changed, read }: Version,
    places: Found['uses'],
  ): Effect.fn.Return<typeof NamePlaces.Type.uses, ReviewError, Services> {
    const inOrder = places.toSorted(orderIn(changed));
    const shown = Map.groupBy(inOrder.slice(0, matchLimit), ({ path }) => path);
    const listed: (typeof NamedPlace.Type)[] = [];

    for (const [path, own] of shown) {
      const lines = ((yield* read(path)) ?? '').split('\n');
      const file = changed.get(path);

      for (const { line, start, end } of own) {
        const excerpt = excerptOf(lines[line - 1] ?? '', start, end - start);

        listed.push({ ...(file === undefined ? {} : { file }), path, line, start, end, excerpt });
      }
    }

    return { total: places.length, places: listed };
  });

  /** Says who leads to a name. Each step leads to the next one, so they keep their order. */
  const listCallers = Effect.fnUntraced(function* (version: Version, callers?: Callers) {
    const { only, lost, steps = [] } = callers ?? {};
    const places = [];

    for (const { name, isNew, ...place } of steps) {
      const listed = yield* list(version, [place]);

      for (const one of listed.places) {
        places.push({ ...one, caller: { name, isNew } });
      }
    }

    return {
      ...(only && { only }),
      ...(lost !== undefined && { lost }),
      ...(places.length > 0 && { callers: { total: steps.length, places } }),
    };
  });

  /** Finds the name at a character, or that of the function around some lines. */
  const findAt = Effect.fnUntraced(function* (
    { links }: Version,
    path: string,
    { line, character, last }: Omit<typeof NameAt.Type, 'path' | 'side'>,
  ) {
    const around = last === undefined ? undefined : yield* links.around(path, line, last);
    const at = last === undefined ? { line, start: character } : around;

    return at && (yield* links.find(path, at.line, at.start));
  });

  return Effect.fn('findName')(function* ({ path, side, ...at }) {
    // A file that Git no longer tracks is deleted and new at once, under the same path.
    const match = files.findIndex((file) => file.path === path && pathIn(side, file) !== undefined);
    const index = match === -1 ? files.findIndex((file) => file.path === path) : match;
    const file = files[index];
    const version = yield* open(side);
    const own = file ? pathIn(side, file) : path;

    const found = own === undefined ? undefined : yield* findAt(version, own, at);

    if (!found) {
      return undefined;
    }

    const { name, definitions, from, uses, unknown, tooLong, otherLanguages, callers } = found;

    return {
      name,
      ...(from === undefined ? {} : { from }),
      definitions: yield* list(version, definitions),
      ...(found.passedIn && { passedIn: yield* list(version, [found.passedIn]) }),
      ...(found.stopped === undefined ? {} : { stopped: found.stopped }),
      uses: yield* list(version, uses),
      ...(yield* listCallers(version, callers)),
      unknown: yield* list(version, unknown),
      tooLong,
      otherLanguages,
    };
  });
};
