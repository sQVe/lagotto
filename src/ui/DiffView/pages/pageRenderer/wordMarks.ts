import type { FileDiffMetadata } from '@pierre/diffs';

import { boundary, linesOf } from '../../selection/codeRange.ts';
import type { ChangedPart, ChangedWords } from './changedWords.ts';
import { hasChangedWords, isAllChanged, isWhole } from './hasChangedWords.ts';
import type { Answer, Question } from './wordWorker.ts';

type Compared = Pick<FileDiffMetadata, 'additionLines' | 'deletionLines' | 'hunks' | 'type'>;

export interface WordMarks {
  /** Compares a page before it is drawn. */
  readonly prime: (diff: Compared) => void;
  /** Marks the changed words of a drawn page, now or as soon as they are known. */
  readonly show: (container: HTMLElement, diff: Compared) => void;
  readonly drop: (container: HTMLElement) => void;
}

interface Shown {
  readonly diff: Compared;
  readonly ranges: readonly StaticRange[];
}

/** How wide some indentation is, in characters. */
type IndentWidth = (indent: string) => number;

const name = 'changed-word';

// Search matches go on top.
const priority = -3;

const asked = new Map<number, (words: ChangedWords) => void>();
let worker: Worker | undefined;
let lastQuestion = 0;

/** Compares outside the page, because a large change takes longer than one frame. */
const compare = (diff: Compared, answered: (words: ChangedWords) => void) => {
  if (typeof Worker === 'undefined') {
    return;
  }

  if (!worker) {
    worker = new Worker(new URL('./wordWorker.ts', import.meta.url), { type: 'module' });

    worker.addEventListener('message', ({ data }: MessageEvent<Answer>) => {
      asked.get(data.id)?.(data.words);
      asked.delete(data.id);
    });
  }

  const [old, next] = [diff.deletionLines, diff.additionLines].map((lines) =>
    lines.map((line) => line.replace(/\r?\n$/u, '')),
  );

  const question: Question = { id: ++lastQuestion, old: old ?? [], next: next ?? [] };

  asked.set(question.id, answered);
  worker.postMessage(question, []);
};

/**
 * Chromium paints no highlight behind a tab, so the style sheet fills changed indentation. It needs
 * to know from and to which column, in characters.
 */
const markTabs = (row: HTMLElement, { start, end }: ChangedPart, widthOf: IndentWidth) => {
  const indent = /^[\t ]*/u.exec(row.textContent)?.[0] ?? '';

  if (indent.slice(start, end).includes('\t')) {
    row.dataset.changedTabs = '';
    row.style.setProperty('--tabs-start', String(widthOf(indent.slice(0, start))));
    row.style.setProperty('--tabs-end', String(widthOf(indent.slice(0, end))));
  }
};

/** Notes which lines have no word that stayed the same. */
const noteAllChanged = (rows: readonly HTMLElement[], parts: readonly ChangedPart[]) => {
  for (const [line, own] of Map.groupBy(parts, (part) => part.line)) {
    const row = rows[line];

    row?.toggleAttribute('data-all-changed', isAllChanged(row.textContent, own));
  }
};

const rangesIn = (
  rows: readonly HTMLElement[],
  parts: readonly ChangedPart[],
  widthOf: IndentWidth,
): StaticRange[] =>
  parts.flatMap((part) => {
    const { line, start, end } = part;
    const row = rows[line];

    // Git and this comparison can disagree on which of two equal lines is the new one.
    if (row?.dataset.lineType?.startsWith('change-') !== true) {
      return [];
    }

    markTabs(row, part, widthOf);

    const from = boundary(row, start);
    const to = boundary(row, end);

    return from && to
      ? [
          new StaticRange({
            startContainer: from.text,
            startOffset: from.remaining,
            endContainer: to.text,
            endOffset: to.remaining,
          }),
        ]
      : [];
  });

const sharedHighlight = () => {
  const known = CSS.highlights.get(name);

  if (known) {
    return known;
  }

  const highlight = new Highlight();

  highlight.priority = priority;
  CSS.highlights.set(name, highlight);

  return highlight;
};

export const wordMarks = (widthOf: IndentWidth): WordMarks => {
  const known = new WeakMap<Compared, ChangedWords | 'asked'>();
  const shown = new Map<HTMLElement, Shown>();

  const drop = (container: HTMLElement) => {
    shown.get(container)?.ranges.forEach((range) => CSS.highlights.get(name)?.delete(range));
    shown.delete(container);
  };

  const paint = (container: HTMLElement, diff: Compared, words: ChangedWords) => {
    const root = container.shadowRoot;

    drop(container);

    if (!root) {
      return;
    }

    const highlight = sharedHighlight();

    const [left, right] = [linesOf(root, 'left'), linesOf(root, 'right')];

    noteAllChanged(left, words.left);
    noteAllChanged(right, words.right);

    const ranges = [
      ...rangesIn(left, words.left, widthOf),
      ...rangesIn(right, words.right, widthOf),
    ];

    ranges.forEach((range) => highlight.add(range));
    shown.set(container, { diff, ranges });
  };

  const prime = (diff: Compared) => {
    if (known.has(diff) || !hasChangedWords(diff)) {
      return;
    }

    known.set(diff, 'asked');

    compare(diff, (words) => {
      known.set(diff, words);

      for (const [container, page] of Array.from(shown)) {
        if (page.diff === diff) {
          paint(container, diff, words);
        }
      }
    });
  };

  return {
    prime,
    show: (container, diff) => {
      container.toggleAttribute('data-whole', isWhole(diff));
      prime(diff);

      const words = known.get(diff);

      if (words === undefined || words === 'asked') {
        drop(container);
        shown.set(container, { diff, ranges: [] });
      } else {
        paint(container, diff, words);
      }
    },
    drop,
  };
};
