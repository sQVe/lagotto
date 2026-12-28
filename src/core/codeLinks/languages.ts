/** The grammar for each ending of a file name. */
const grammars = new Map([
  ['ts', 'typescript'],
  ['mts', 'typescript'],
  ['cts', 'typescript'],
  ['tsx', 'tsx'],
  ['js', 'javascript'],
  ['mjs', 'javascript'],
  ['cjs', 'javascript'],
  ['jsx', 'javascript'],
]);

export const grammarOf = (path: string): string | undefined =>
  grammars.get(path.slice(path.lastIndexOf('.') + 1));

/** Whether there are rules for the language of a file. */
export const hasRules = (path: string): boolean => grammarOf(path) !== undefined;

/** What Git calls the files that there are rules for. */
export const ruledFiles: readonly string[] = Array.from(grammars.keys(), (ending) => '*.' + ending);

/** The endings of files that hold code of these languages inside another language. */
const embedders = ['vue', 'svelte', 'astro', 'mdx', 'html', 'htm'];

/** Whether a file can hold code that there are rules for, but is not in that language itself. */
export const canEmbed = (path: string): boolean => {
  const ending = path.slice(path.lastIndexOf('.') + 1);

  return embedders.includes(ending.toLowerCase());
};

/** What Git calls the files that can hold such code. */
export const embeddingFiles: readonly string[] = embedders.map((ending) => ':(icase)*.' + ending);

/** A longer file is most often generated, and reading it would hold up everything else. */
export const longestText = 1_048_576;
