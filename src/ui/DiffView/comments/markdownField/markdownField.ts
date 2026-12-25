import { history, redo, standardKeymap, undo } from '@codemirror/commands';
import {
  deleteMarkupBackward,
  insertNewlineContinueMarkupCommand,
} from '@codemirror/lang-markdown';
import { syntaxTree } from '@codemirror/language';
import { Annotation, EditorState, Transaction } from '@codemirror/state';
import type { StateCommand } from '@codemirror/state';
import { EditorView, keymap, placeholder } from '@codemirror/view';

import { drawMarks } from './drawing.ts';
import { commentMarkdown } from './language.ts';

interface Options {
  readonly text: string;
  /** What a screen reader calls it. */
  readonly label: string;
  /** The element that says more about it. */
  readonly describedBy: string | undefined;
  readonly type: (text: string) => void;
  readonly focus: () => void;
  readonly blur: () => void;
}

/** A field that draws Markdown while the reader writes it. The text stays exactly as typed. */
export interface MarkdownField {
  readonly element: HTMLElement;
  readonly text: () => string;
  readonly selected: () => { readonly from: number; readonly to: number };
  /** Takes another text without reporting it. */
  readonly replace: (text: string) => void;
  readonly select: (from: number, to: number) => void;
  readonly hasFocus: () => boolean;
  readonly focus: () => void;
  readonly close: () => void;
}

/** One pause this long splits what an undo takes back. */
const pause = 1000;

const replaced = Annotation.define<boolean>();

const newLine = insertNewlineContinueMarkupCommand({ nonTightLists: false });

/** A second Enter ends a quote, with the empty line that Markdown needs before other text. */
const endQuote: StateCommand = ({ state, dispatch }) => {
  const { main } = state.selection;
  const { from, to, text } = state.doc.lineAt(main.head);
  const isAtEnd = main.empty && main.head === to;
  const isBare = /^ {0,3}>\s*$/u.test(text);
  const node = syntaxTree(state).resolveInner(from + text.indexOf('>'), 1);

  // Code can have the same line.
  if (!isAtEnd || !isBare || node.name !== 'QuoteMark') {
    return false;
  }

  dispatch(
    state.update({
      changes: { from, to, insert: '\n' },
      selection: { anchor: from + 1 },
      scrollIntoView: true,
      userEvent: 'input',
    }),
  );

  return true;
};

const enter = [endQuote, newLine].map((run) => ({ key: 'Enter', run, shift: run }));

const keys = keymap.of([
  ...enter,
  { key: 'Backspace', run: deleteMarkupBackward },
  { key: 'Mod-z', run: undo, shift: redo, preventDefault: true },
  { key: 'Ctrl-y', run: redo, preventDefault: true },
  ...standardKeymap,
]);

/** CodeMirror scrolls nothing past an element that is sticky, and the page of a comment is in one. */
const followCursor = EditorView.updateListener.of(({ transactions, view }) => {
  if (!transactions.some(({ scrollIntoView }) => scrollIntoView)) {
    return;
  }

  view.requestMeasure({
    read: () => {
      const { node } = view.domAtPos(view.state.selection.main.head);
      const element = node instanceof Element ? node : node.parentElement;

      return element?.closest('.cm-line');
    },
    write: (line) => {
      line?.scrollIntoView({ block: 'nearest' });
    },
  });
});

export const markdownField = ({
  text,
  label,
  describedBy,
  type,
  focus,
  blur,
}: Options): MarkdownField => {
  const view = new EditorView({
    state: EditorState.create({
      doc: text,
      extensions: [
        history({ newGroupDelay: pause }),
        commentMarkdown,
        drawMarks,
        keys,
        placeholder('Comment'),
        EditorView.lineWrapping,
        followCursor,
        EditorView.editorAttributes.of({ class: 'markdownField' }),
        EditorView.contentAttributes.of({
          class: 'commentField',
          'aria-label': label,
          spellcheck: 'true',
          ...(describedBy === undefined ? {} : { 'aria-describedby': describedBy }),
        }),
        EditorView.updateListener.of(({ docChanged, transactions, state }) => {
          const isOwn = transactions.some((one) => one.annotation(replaced) === true);

          if (docChanged && !isOwn) {
            type(state.doc.toString());
          }
        }),
      ],
    }),
  });

  view.contentDOM.addEventListener('focus', focus);
  view.contentDOM.addEventListener('blur', blur);

  return {
    element: view.dom,
    text: () => view.state.doc.toString(),
    selected: () => {
      const { from, to } = view.state.selection.main;

      return { from, to };
    },
    replace: (next) => {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: next },
        annotations: [replaced.of(true), Transaction.addToHistory.of(false)],
      });
    },
    select: (from, to) => {
      const { length } = view.state.doc;

      view.dispatch({ selection: { anchor: Math.min(from, length), head: Math.min(to, length) } });
    },
    hasFocus: () => document.activeElement === view.contentDOM,
    focus: () => {
      view.focus();
    },
    close: () => {
      view.destroy();
    },
  };
};
