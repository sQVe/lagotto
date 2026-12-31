export interface Description {
  readonly sentence: string;
  /** The whole comment, with a new line only where a paragraph, a list item or a tag starts. */
  readonly comment: string;
}

const toolNames = [
  '(?:eslint|oxlint|stylelint|biome|prettier|dprint|deno)-(?:disable|enable|ignore|lint-|env)',
  '(?:eslint|jshint) [\\w@/-]+:',
  'globals? [\\w$]+(?:: ?\\w+)?(?:, ?[\\w$]+(?:: ?\\w+)?)*\\s*$',
  '(?:cspell|tslint|jscs|spell-checker|node:coverage)\\b[: ]',
  '(?:istanbul|c8|v8) ignore',
  '@ts-[a-z-]+',
  '@(?:vitest|jest)-environment',
  '@vite-ignore',
  '@jsx\\w*\\s',
  '@(?:no)?flow\\b',
  '[#@]__[A-Z_]+__',
  '#(?:end)?region\\b',
  '<(?:reference|amd-)',
  'webpack[A-Z]\\w*:',
  '[#@] ?source(?:Mapping)?URL=',
];

const forTool = new RegExp('^\\s*(?:' + toolNames.join('|') + ')', 'u');
const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });

/** What ends in a dot but does not end a sentence. */
const shortForm = /\b(?:e\.g|i\.e|cf|vs)\.\s*$/iu;

const isBlock = (comment: string) => comment.startsWith('/*');

const wordsOf = (comment: string) => {
  if (!isBlock(comment)) {
    return comment.replace(/^\/{2,}/u, '');
  }

  const lines = comment
    .replace(/^\/\*+/u, '')
    .replace(/\*+\/$/u, '')
    .split(/\r?\n/u);

  return lines.map((line, index) => (index === 0 ? line : line.replace(/^\s*\*/u, ''))).join('\n');
};

const saysSomething = (line: string) => /[\p{L}\p{N}]/u.test(line);

const startsItem = (line: string) => /^(?:@\w|[-*+] |\d+[.)] )/u.test(line);

/** Joins the lines that only broke because the code is no wider. */
const joinLines = (comment: string) => {
  const joined: string[] = [];

  for (const line of comment.split('\n').map((text) => text.trim())) {
    const previous = joined.at(-1);
    const goesOn = previous !== undefined && saysSomething(previous) && saysSomething(line);

    if (goesOn && !startsItem(line)) {
      joined[joined.length - 1] = previous + ' ' + line;
    } else {
      joined.push(line);
    }
  }

  return joined.slice(joined.findIndex(saysSomething));
};

const firstSentence = (paragraph: string) => {
  let sentence = '';

  for (const { segment } of sentences.segment(paragraph)) {
    sentence += segment;

    if (!shortForm.test(sentence)) {
      break;
    }
  }

  return sentence.trim();
};

const withoutLinks = (text: string) =>
  text.replace(
    /\{@link(?:code|plain)?\s+([^\s|}]+)(?:\s*\|\s*|\s+)?([^}]*)\}/gu,
    (_, target: string, label: string) => label.trim() || target,
  );

/** Says what the comments directly above a function tell a reader, without those for tools. */
export const descriptionIn = (comments: readonly string[]): Description | undefined => {
  const parts = comments
    .map((comment) => ({ isBlock: isBlock(comment), words: withoutLinks(wordsOf(comment)) }))
    .filter(({ words }) => !forTool.test(words));

  // A comment that ends in a line that only divides is still the comment of the function.
  const last = parts.findLastIndex(({ words }) => saysSomething(words));
  const block = parts.findLastIndex((part) => part.isBlock);
  const start = block === last ? last : block + 1;
  const own = parts.slice(start, last + 1);
  const words = own.map((part) => part.words).join('\n');
  const lines = joinLines(words);
  const [first = ''] = lines;
  const sentence = startsItem(first) ? '' : firstSentence(first);

  return sentence === '' ? undefined : { sentence, comment: lines.join('\n').trim() };
};
