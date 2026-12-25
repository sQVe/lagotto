import { syntaxTree } from '@codemirror/language';
import type { Range } from '@codemirror/state';
import { Decoration, ViewPlugin, WidgetType } from '@codemirror/view';
import type { DecorationSet, EditorView, ViewUpdate } from '@codemirror/view';

import { marksIn } from './marks.ts';
import type { Mark } from './marks.ts';

class Bullet extends WidgetType {
  override eq() {
    return true;
  }

  override toDOM() {
    const element = document.createElement('span');

    element.className = 'markdownMarker';
    element.textContent = '•';

    return element;
  }
}

class Task extends WidgetType {
  readonly #isDone: boolean;

  constructor(isDone: boolean) {
    super();
    this.#isDone = isDone;
  }

  override eq(other: WidgetType) {
    return other instanceof Task && other.#isDone === this.#isDone;
  }

  /** Keeps the element, and so the focus that can be on it. */
  override updateDOM(dom: HTMLElement) {
    if (dom instanceof HTMLInputElement) {
      dom.checked = this.#isDone;
    }

    return dom instanceof HTMLInputElement;
  }

  override toDOM(view: EditorView) {
    const input = document.createElement('input');

    input.type = 'checkbox';
    input.className = 'markdownTask';
    input.checked = this.#isDone;
    input.ariaLabel = 'Done';

    // The cursor stays where it is, so that the reader can type on.
    input.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });

    input.addEventListener('change', () => {
      const start = view.posAtDOM(input);
      const { from, text } = view.state.doc.lineAt(start);
      const mark = text.indexOf('[', start - from);
      const insert = input.checked ? 'x' : ' ';

      view.dispatch({
        changes: { from: from + mark + 1, to: from + mark + 2, insert },
        userEvent: 'input',
      });
    });

    return input;
  }

  override ignoreEvent() {
    return true;
  }
}

const hidden = Decoration.replace({});
const bullet = Decoration.replace({ widget: new Bullet() });

const classOf = (name: string) => 'markdown' + name.charAt(0).toUpperCase() + name.slice(1);

const decorate = (mark: Mark): Range<Decoration> => {
  const { from, to } = mark;

  if (mark.kind === 'line') {
    return Decoration.line({ class: classOf(mark.name) }).range(from);
  }

  if (mark.kind === 'style') {
    return Decoration.mark({ class: classOf(mark.name) }).range(from, to);
  }

  if (mark.kind === 'task') {
    return Decoration.replace({ widget: new Task(mark.done) }).range(from, to);
  }

  return (mark.kind === 'bullet' ? bullet : hidden).range(from, to);
};

const draw = (view: EditorView): DecorationSet => {
  const found = view.visibleRanges.flatMap((seen) => marksIn(view.state, seen, view.hasFocus));

  return Decoration.set(found.map(decorate), true);
};

class Drawing {
  drawn: DecorationSet;
  readonly #view: EditorView;
  readonly #closed = new AbortController();
  #isPressed = false;
  #isLate = false;

  constructor(view: EditorView) {
    this.#view = view;
    this.drawn = draw(view);
  }

  /** Waits with the markers, because the text would move under the pointer and select a part. */
  press() {
    const released = new AbortController();
    const signal = AbortSignal.any([released.signal, this.#closed.signal]);

    const release = () => {
      released.abort();
      this.#isPressed = false;
      this.#view.dispatch({});
    };

    this.#isPressed = true;

    // A menu or a dialog can take the release itself.
    for (const type of ['mouseup', 'dragend', 'contextmenu', 'keydown']) {
      globalThis.addEventListener(type, release, { signal, capture: type === 'keydown' });
    }
  }

  destroy() {
    this.#closed.abort();
  }

  update(update: ViewUpdate) {
    const { view, changes, startState, state } = update;
    const isParsed = syntaxTree(startState) !== syntaxTree(state);

    const isChanged = [
      update.docChanged,
      update.selectionSet,
      update.viewportChanged,
      update.focusChanged,
      isParsed,
    ].includes(true);

    // What is hidden could get the end of a line in it.
    this.#isPressed &&= !update.docChanged;

    // Drawing the text again would end the word that an input method is still working on.
    if (view.composing || this.#isPressed) {
      this.#isLate = true;
      this.drawn = this.drawn.map(changes);
    } else if (isChanged || this.#isLate) {
      this.#isLate = false;
      this.drawn = draw(view);
    }
  }
}

export const drawMarks = ViewPlugin.fromClass(Drawing, {
  decorations: ({ drawn }) => drawn,
  eventObservers: {
    mousedown({ button }) {
      if (button === 0) {
        this.press();
      }
    },
  },
});
