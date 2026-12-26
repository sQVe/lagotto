import { createRequire } from 'node:module';

import library from '@vscode/tree-sitter-wasm';
import type { Language, Parser, Tree } from '@vscode/tree-sitter-wasm';
import { Effect } from 'effect';

import { grammarOf } from './languages.ts';

/** Reads a syntax tree, which is gone once `read` returns. */
export type ReadTree = <A>(
  path: string,
  text: string,
  read: (tree: Tree) => A,
) => Effect.Effect<A | undefined>;

// The grammar does not know them. Spaces keep every other name in its place.
const variance =
  /(?<=[<,]\s*(?:const\s+)?)(?:in\s+out|in|out)(?=\s+(?!(?:in|instanceof|as|satisfies)\b)[\w$])/gu;

// The grammar reads the name after it as one that exists. `const` has the same length and scope.
const using =
  /(?<=(?:^|[;:{}()]|\*\/)[ \t]*)(?:await[ \t]+)?using(?=[ \t]+[\p{ID_Start}$_][\p{ID_Continue}$]*(?:\s|\/\*[^*]*\*\/)*(?:=[^=>]|:|of\b))/gmu;

const withConst = (text: string) => text.replace(using, (words) => 'const'.padStart(words.length));

const withoutVariance = (text: string) =>
  text.replace(variance, (words) => words.replace(/\S/gu, ' '));

const { resolve } = createRequire(import.meta.url);

// WebAssembly never gives back the memory of a grammar, so all readers share them.
const languages = new Map<string, Promise<Language>>();

const languageOf = (grammar: string) => {
  const file = resolve('@vscode/tree-sitter-wasm/wasm/tree-sitter-' + grammar + '.wasm');
  const known = languages.get(grammar);

  if (known) {
    return known;
  }

  const language = library.Language.load(file);

  languages.set(grammar, language);

  // The next reader tries again.
  language.catch(() => {
    languages.delete(grammar);
  });

  return language;
};

let started: Promise<Parser> | undefined;

const startParser = async () => {
  try {
    await library.Parser.init();

    return new library.Parser();
  } catch (error) {
    // The next reader tries again.
    started = undefined;

    throw error;
  }
};

export const treeReader = Effect.fn('treeReader')(function* (): Effect.fn.Return<ReadTree> {
  const parser = yield* Effect.promise(() => (started ??= startParser()));

  return Effect.fnUntraced(function* (path, text, read) {
    const grammar = grammarOf(path);

    if (grammar === undefined) {
      return undefined;
    }

    parser.setLanguage(yield* Effect.promise(() => languageOf(grammar)));

    const known = withConst(text);
    let tree = parser.parse(known);

    if (tree?.rootNode.hasError === true) {
      tree.delete();
      tree = parser.parse(withoutVariance(known));
    }

    if (!tree) {
      return undefined;
    }

    try {
      return read(tree);
    } finally {
      // The memory of WebAssembly is not collected by itself.
      tree.delete();
    }
  });
});
