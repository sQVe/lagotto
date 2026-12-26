import { getFiletypeFromFileName, getSharedHighlighter } from '@pierre/diffs';
import { Effect, Schema, Stream } from 'effect';
import { Component, Mount } from 'effect/ui';

import { diffTheme } from './pages/pageRenderer/diffTheme.ts';

/** Some text of a line, and the character of the line that it starts at. */
interface Part {
  readonly node: Text;
  readonly start: number;
}

const colored = /--diffs-token-(keyword|string|comment|constant|function|parameter)/u;

const highlightOf = (color: string) => {
  const name = 'code-' + color;
  const highlight = CSS.highlights.get(name) ?? new Highlight();

  CSS.highlights.set(name, highlight);

  return highlight;
};

const tokensIn = async (path: string, line: string) => {
  const lang = getFiletypeFromFileName(path);
  const { theme, preferredHighlighter } = diffTheme;

  const highlighter = await getSharedHighlighter({
    themes: [theme],
    langs: [lang],
    preferredHighlighter,
  });

  return highlighter.codeToTokens(line, { theme, lang }).tokens.flat();
};

const rangeIn = ({ node, start }: Part, from: number, to: number) => {
  const first = Math.max(0, from - start);
  const last = Math.min(node.length, to - start);

  if (first >= last) {
    return undefined;
  }

  const range = document.createRange();

  range.setStart(node, first);
  range.setEnd(node, last);

  return range;
};

/** The texts in an element. Marked text is left out, because it has a color of its own. */
const partsOf = (element: HTMLElement, from: number) => {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const parts: Part[] = [];
  let start = from;

  while (walker.nextNode()) {
    const { currentNode: node } = walker;

    if (node instanceof Text) {
      if (!node.parentElement?.closest('mark')) {
        parts.push({ node, start });
      }

      start += node.length;
    }
  }

  return parts;
};

/**
 * Gives a part of a line the colors that it has in the diff. The highlighter gets the whole line,
 * because a part can start inside a text. The elements stay as they are.
 */
export const ColorCode = Mount.make(
  'ColorCode',
  {
    args: {
      path: Schema.String,
      line: Schema.String,
      /** The character of the line that the element starts at. */
      from: Schema.Int,
    },
  },
  (element: HTMLElement, first, changes) => {
    const drawn: { readonly highlight: Highlight; readonly range: Range }[] = [];

    const clear = () => {
      for (const { highlight, range } of drawn.splice(0)) {
        highlight.delete(range);
      }
    };

    const color = Effect.fnUntraced(function* ({ path, line, from }: typeof first) {
      clear();

      // Without colors, the text still reads.
      const tokens = yield* Effect.tryPromise(() => tokensIn(path, line)).pipe(
        Effect.orElseSucceed(() => []),
      );

      const parts = partsOf(element, from);

      for (const { content, offset, color: value = '' } of tokens) {
        const name = colored.exec(value)?.[1];

        for (const part of name === undefined ? [] : parts) {
          const range = rangeIn(part, offset, offset + content.length);

          if (name !== undefined && range) {
            const highlight = highlightOf(name);

            highlight.add(range);
            drawn.push({ highlight, range });
          }
        }
      }
    });

    return Stream.concat(Stream.succeed(first), changes).pipe(
      Stream.switchMap((next) => Stream.fromEffect(color(next))),
      Stream.runDrain,
      Effect.ensuring(Effect.sync(clear)),
      Effect.as(Component.noop),
    );
  },
);
