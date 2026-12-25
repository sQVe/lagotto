import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import type { Extension } from '@codemirror/state';

export const commentMarkdown: Extension = markdown({
  base: markdownLanguage,
  addKeymap: false,
  completeHTMLTags: false,
  // A dash under a paragraph would turn it into a heading until the rest of the list is there.
  extensions: { remove: ['SetextHeading'] },
});
