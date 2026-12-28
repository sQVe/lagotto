import {
  cursorLineEnd,
  deleteCharForward,
  deleteToLineStart,
  history,
  isolateHistory,
  redo,
  standardKeymap,
  undo,
} from '@codemirror/commands';
import {
  deleteMarkupBackward,
  insertNewlineContinueMarkupCommand,
} from '@codemirror/lang-markdown';
import { syntaxTree } from '@codemirror/language';
import { Annotation, EditorState, Transaction } from '@codemirror/state';
import type { ChangeSet, ChangeSpec, StateCommand } from '@codemirror/state';
import { dropCursor, EditorView, keymap, placeholder } from '@codemirror/view';
import type { Command } from '@codemirror/view';

import { startOfWord } from '../../../../kit/keyboard/terminalKeys.ts';
import type { ReadPicture } from './attachment.ts';
import { drawMarks } from './drawing.ts';
import { commentMarkdown } from './language.ts';

/** What the reader changed in one field, for another one with the same text. */
export type Typed = ChangeSet;

interface Options {
  readonly text: string;
  /** What a screen reader calls it. */
  readonly label: string;
  /** The element that says more about it. */
  readonly describedBy: string | undefined;
  readonly readPicture: ReadPicture;
  readonly type: (text: string, typed: Typed) => void;
}

/** Each part goes after the one before, with a space around it. */
interface Place {
  readonly insert: (part: string) => void;
  readonly giveUp: () => void;
}

/** A field that draws Markdown while the reader writes it. The text stays exactly as typed. */
export interface MarkdownField {
  readonly element: HTMLElement;
  readonly text: () => string;
  readonly selected: () => { readonly from: number; readonly to: number };
  /** Takes another text without reporting it. */
  readonly replace: (text: string) => void;
  /** Takes what the reader typed in another field, which leaves the text there as given. */
  readonly follow: (typed: Typed, text: string) => void;
  readonly select: (from: number, to: number) => void;
  /**
   * Keeps a place in the text for something that comes later, while the reader types on. It is under
   * the pointer, or else what is selected.
   */
  readonly keepPlace: (pointer?: { readonly x: number; readonly y: number }) => Place;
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

/** Where a deletion starts that would end inside something drawn as one, such as a picture. */
const beforeDrawn = (view: EditorView, place: number) => {
  const starts = [place];

  for (const rangesIn of view.state.facet(EditorView.atomicRanges)) {
    rangesIn(view).between(place, place, (from, to) => {
      if (from < place && to > place) {
        starts.push(from);
      }
    });
  }

  return Math.min(...starts);
};

/** Deletes back to a space, or joins the line to the one before when the cursor is at its start. */
const deleteWord: Command = (view) => {
  const { main } = view.state.selection;
  const { from: lineStart, text } = view.state.doc.lineAt(main.from);
  const before = text.slice(0, main.from - lineStart);
  const back = before === '' ? Math.max(0, lineStart - 1) : lineStart + startOfWord(before);
  const from = main.empty ? beforeDrawn(view, back) : main.from;

  view.dispatch({
    changes: { from, to: main.to },
    selection: { anchor: from },
    scrollIntoView: true,
    userEvent: 'delete.backward',
  });

  return true;
};

/** Makes a deletion one step of the history. It would else join what was typed just before it. */
const asOneStep =
  (run: Command): Command =>
  (view) => {
    const split = { annotations: isolateHistory.of('full') };

    view.dispatch(split);

    const isDone = run(view);

    view.dispatch(split);

    return isDone;
  };

const enter = [endQuote, newLine].map((run) => ({ key: 'Enter', run, shift: run }));

const keys = keymap.of([
  ...enter,
  { key: 'Backspace', run: deleteMarkupBackward },
  { key: 'Mod-z', run: undo, shift: redo, preventDefault: true },
  { key: 'Ctrl-y', run: redo, preventDefault: true },
  { key: 'Ctrl-w', run: asOneStep(deleteWord), preventDefault: true },
  { key: 'Ctrl-u', run: asOneStep(deleteToLineStart), preventDefault: true },
  { key: 'Ctrl-d', run: deleteCharForward, preventDefault: true },
  { key: 'Ctrl-e', run: cursorLineEnd, preventDefault: true },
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
      // The observer of the review is older, so it takes in the new height before this one scrolls.
      // After the scroll, it would read the new place with the old height and hold another file.
      const observer = new ResizeObserver(() => {
        observer.disconnect();
        line?.scrollIntoView({ block: 'nearest' });
      });

      observer.observe(view.dom);
    },
  });
});

/** Leaves files to the box around the field. CodeMirror would put what is in them in the text. */
const leaveFiles = EditorView.domEventHandlers({
  drop: ({ dataTransfer }) => dataTransfer?.types.includes('Files') === true,
});

const pageHistory = new Set(['historyUndo', 'historyRedo']);

/**
 * The browser has one history for the whole page. It asks the field that was typed in last, also
 * while the reader is somewhere else, and the history of the field answers unless this comes first.
 */
const refusePageHistory = EditorView.domEventHandlers({
  beforeinput: ({ inputType }, { contentDOM }) =>
    pageHistory.has(inputType) && !contentDOM.contains(document.activeElement),
});

export const markdownField = ({
  text,
  label,
  describedBy,
  readPicture,
  type,
}: Options): MarkdownField => {
  const places = new Set<{ from: number; to: number }>();

  const view = new EditorView({
    state: EditorState.create({
      doc: text,
      extensions: [
        refusePageHistory,
        history({ newGroupDelay: pause }),
        commentMarkdown,
        drawMarks(readPicture),
        keys,
        placeholder('Comment'),
        dropCursor(),
        leaveFiles,
        EditorView.lineWrapping,
        followCursor,
        EditorView.editorAttributes.of({ class: 'markdownField' }),
        EditorView.contentAttributes.of({
          class: 'commentField',
          'aria-label': label,
          spellcheck: 'true',
          ...(describedBy === undefined ? {} : { 'aria-describedby': describedBy }),
        }),
        EditorView.updateListener.of(({ docChanged, changes, transactions, state }) => {
          for (const place of places) {
            const isTouched = changes.touchesRange(place.from, place.to) !== false;

            place.from = changes.mapPos(place.from, -1);
            // What the reader wrote in the selection since then must stay.
            place.to = isTouched ? place.from : changes.mapPos(place.to, -1);
          }

          const isOwn = transactions.some((one) => one.annotation(replaced) === true);

          if (docChanged && !isOwn) {
            type(state.doc.toString(), changes);
          }
        }),
      ],
    }),
  });

  const keepPlace: MarkdownField['keepPlace'] = (pointer) => {
    const pointed = pointer && view.posAtCoords(pointer);
    const { from, to } = view.state.selection.main;
    const place = pointed == null ? { from, to } : { from: pointed, to: pointed };

    places.add(place);

    return {
      insert: (part) => {
        const { doc, selection } = view.state;
        const { from: start, to: end } = place;
        const before = doc.sliceString(Math.max(0, start - 1), start);
        const after = doc.sliceString(end, end + 1);
        const insert = (/\S/u.test(before) ? ' ' : '') + part + (/\s/u.test(after) ? '' : ' ');
        const next = start + insert.length;
        const isAtCursor = selection.main.from === start && selection.main.to === end;
        // Files that came later at the same place go after this one.
        const later = Array.from(places).filter((one) => one.from >= start && one.to <= end);

        view.dispatch({
          changes: { from: start, to: end, insert },
          ...(isAtCursor ? { selection: { anchor: next }, scrollIntoView: view.hasFocus } : {}),
          userEvent: 'input.drop',
        });

        for (const one of later) {
          one.from = next;
          one.to = next;
        }
      },
      giveUp: () => {
        places.delete(place);
      },
    };
  };

  /** An undo here leaves it, because it was not typed here. */
  const take = (changes: ChangeSpec) => {
    view.dispatch({
      changes,
      annotations: [replaced.of(true), Transaction.addToHistory.of(false)],
    });
  };

  const replace = (next: string) => {
    take({ from: 0, to: view.state.doc.length, insert: next });
  };

  return {
    element: view.dom,
    text: () => view.state.doc.toString(),
    selected: () => {
      const { from, to } = view.state.selection.main;

      return { from, to };
    },
    replace,
    follow: (typed, next) => {
      const { doc } = view.state;
      const isSame = typed.length === doc.length && typed.apply(doc).toString() === next;

      if (isSame) {
        take(typed);
      } else {
        replace(next);
      }
    },
    select: (from, to) => {
      const { length } = view.state.doc;

      view.dispatch({ selection: { anchor: Math.min(from, length), head: Math.min(to, length) } });
    },
    keepPlace,
    hasFocus: () => document.activeElement === view.contentDOM,
    focus: () => {
      view.focus();
    },
    close: () => {
      view.destroy();
    },
  };
};
