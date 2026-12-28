import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';

import { attachmentName } from '../../../../core/attachments/attachments.ts';
import { isPicturePath } from '../../../../core/picturePath.ts';

type SyntaxNode = ReturnType<typeof syntaxTree>['topNode'];

interface Span {
  readonly from: number;
  readonly to: number;
}

/** How a part of the text is drawn. A bullet and a task are drawn in place of their markers. */
export type Mark = Span &
  (
    | { readonly kind: 'style' | 'line'; readonly name: string }
    | { readonly kind: 'hidden' | 'bullet' }
    | { readonly kind: 'task'; readonly done: boolean }
    | {
        readonly kind: 'attachment';
        readonly path: string;
        readonly name: string;
        readonly isPicture: boolean;
      }
  );

interface Reading {
  readonly state: EditorState;
  /** Whether the cursor is in it or right beside it. */
  readonly isTouched: (span: Span) => boolean;
}

type Draw = (node: SyntaxNode, reading: Reading) => readonly Mark[];

const parseTime = 50;

const markers = new Set(['EmphasisMark', 'StrikethroughMark', 'CodeMark']);

const hide = (from: number, to: number): readonly Mark[] =>
  from < to ? [{ kind: 'hidden', from, to }] : [];

const linesOf = (state: EditorState, { from, to }: Span) => {
  const first = state.doc.lineAt(from).number;
  const last = state.doc.lineAt(to).number;

  return Array.from({ length: last - first + 1 }, (_, at) => state.doc.line(first + at));
};

const isOneLine = (state: EditorState, { from, to }: Span) => state.doc.lineAt(from).to >= to;

const styleLine = ({ from, to }: Span, name: string): Mark => ({ kind: 'line', name, from, to });

const styleLines = (state: EditorState, node: Span, name: string): readonly Mark[] =>
  linesOf(state, node).map((line) => styleLine(line, name));

/** A marker with the space that belongs to it. */
const withSpace = (state: EditorState, { from, to }: Span): Span => {
  const hasSpace = state.sliceDoc(to, to + 1) === ' ';

  return { from, to: hasSpace ? to + 1 : to };
};

const markInline = (node: SyntaxNode, name: string, isOpen: boolean): readonly Mark[] => {
  const { from, to } = node;
  const ends = [node.firstChild, node.lastChild].flatMap((end) => end ?? []);
  const hiding = isOpen ? [] : ends.filter((end) => markers.has(end.name));
  const hidden = hiding.flatMap((end) => hide(end.from, end.to));

  return [{ kind: 'style', name, from, to }, ...hidden];
};

/** Where a link goes. An address between its brackets is only text. */
const addressOf = (node: SyntaxNode) => {
  const [, end] = node.getChildren('LinkMark');

  return end && node.getChildren('URL').find(({ from }) => from >= end.to);
};

/** A link to an attached file. Its address says nothing to the reader, so it never shows. */
const markAttachment = (state: EditorState, node: SyntaxNode): readonly Mark[] => {
  const address = addressOf(node);
  const written = address ? state.sliceDoc(address.from, address.to) : '';
  const path = written.replace(/^<(?<path>.*)>$/u, '$<path>');
  const name = attachmentName(path);
  const isPicture = node.name === 'Image' && isPicturePath(path);
  // The reader can end a sentence with an exclamation mark, right before a file.
  const from = node.name === 'Image' && !isPicture ? node.from + 1 : node.from;
  const { to } = node;

  return name === undefined ? [] : [{ kind: 'attachment', from, to, path, name, isPicture }];
};

const markLink = (state: EditorState, node: SyntaxNode, isOpen: boolean): readonly Mark[] => {
  const [start, end] = node.getChildren('LinkMark');

  // Code such as rows[0] reads as a link without an address.
  if (!start || !end || !addressOf(node)) {
    return [];
  }

  const { from, to } = node;
  const isShown = isOpen || !isOneLine(state, { from: end.from, to });
  const hidden = isShown ? [] : [...hide(start.from, start.to), ...hide(end.from, to)];

  return [{ kind: 'style', name: 'link', from, to }, ...hidden];
};

const markHeading = (state: EditorState, node: SyntaxNode, isOpen: boolean): readonly Mark[] => {
  const marker = node.getChild('HeaderMark');
  const isLarge = ['ATXHeading1', 'ATXHeading2'].includes(node.name);
  const name = isLarge ? 'headingLarge' : 'heading';
  const lines = styleLines(state, node, name);

  if (!marker || isOpen) {
    return lines;
  }

  const { from, to } = withSpace(state, marker);

  return [...lines, ...hide(from, to)];
};

const markCode = (state: EditorState, node: SyntaxNode, isOpen: boolean): readonly Mark[] => {
  const lines = linesOf(state, node);
  const fences = node.name === 'FencedCode' ? node.getChildren('CodeMark').length : 0;
  const first = fences > 0 ? lines[0] : undefined;
  const last = fences > 1 ? lines.at(-1) : undefined;

  const names = new Map([
    [first, 'codeFirst'],
    [last, 'codeLast'],
  ]);

  const edges = isOpen ? [] : [first, last].flatMap((line) => line ?? []);

  return [
    ...lines.map((line) => styleLine(line, names.get(line) ?? 'codeLine')),
    ...edges.flatMap(({ from, to }) => hide(Math.max(from, node.from), to)),
  ];
};

const markItem = (
  state: EditorState,
  node: SyntaxNode,
  isTouched: (span: Span) => boolean,
): readonly Mark[] => {
  const marker = node.getChild('ListMark');
  const isBullet = node.parent?.name === 'BulletList';

  if (!marker) {
    return [];
  }

  const line = styleLines(state, marker, 'item');
  const found = node.getChild('Task')?.getChild('TaskMarker');
  // An item can also have a task in a later paragraph.
  const task = found && isOneLine(state, { from: marker.from, to: found.to }) ? found : undefined;

  if (task) {
    const { from } = isBullet ? marker : task;
    const { to } = task;
    const done = state.sliceDoc(task.from, to) !== '[ ]';

    return isTouched({ from, to }) ? line : [...line, { kind: 'task', from, to, done }];
  }

  const { from, to } = withSpace(state, marker);
  const isHidden = isBullet && !isTouched(marker);

  return isHidden
    ? [...line, { kind: 'bullet', from, to }]
    : [...line, { kind: 'style', name: 'marker', from, to }];
};

const isLineTouched = (span: Span, { state, isTouched }: Reading) =>
  linesOf(state, span).some(isTouched);

const drawHeading: Draw = (node, reading) =>
  markHeading(reading.state, node, isLineTouched(node, reading));

const drawCode: Draw = (node, { state, isTouched }) => markCode(state, node, isTouched(node));

const drawInline =
  (name: string): Draw =>
  (node, { isTouched }) =>
    markInline(node, name, isTouched(node));

const drawers = new Map<string, Draw>([
  ['StrongEmphasis', drawInline('strong')],
  ['Emphasis', drawInline('emphasis')],
  ['Strikethrough', drawInline('strike')],
  ['InlineCode', drawInline('code')],
  ['Link', (node, { state, isTouched }) => markLink(state, node, isTouched(node))],
  ['ATXHeading1', drawHeading],
  ['ATXHeading2', drawHeading],
  ['ATXHeading3', drawHeading],
  ['ATXHeading4', drawHeading],
  ['ATXHeading5', drawHeading],
  ['ATXHeading6', drawHeading],
  ['FencedCode', drawCode],
  ['CodeBlock', drawCode],
  ['ListItem', (node, { state, isTouched }) => markItem(state, node, isTouched)],
  ['Blockquote', (node, { state }) => styleLines(state, node, 'quote')],
  ['Table', (node, { state }) => styleLines(state, node, 'table')],
  [
    'QuoteMark',
    (node, reading) => {
      const { from, to } = withSpace(reading.state, node);

      return isLineTouched(node, reading) ? [] : hide(from, to);
    },
  ],
  ['Escape', (node, { isTouched }) => (isTouched(node) ? [] : hide(node.from, node.from + 1))],
  [
    'HorizontalRule',
    (node, reading) =>
      isLineTouched(node, reading)
        ? []
        : [...styleLines(reading.state, node, 'rule'), ...hide(node.from, node.to)],
  ],
]);

/**
 * How to draw the Markdown in a part of the text. The markers show only where the cursor is, and
 * nowhere while the reader is somewhere else.
 */
export const marksIn = (state: EditorState, seen: Span, isFocused: boolean): readonly Mark[] => {
  const tree = ensureSyntaxTree(state, seen.to, parseTime) ?? syntaxTree(state);
  const { ranges } = state.selection;
  const found: Mark[] = [];

  const isTouched = ({ from, to }: Span) =>
    isFocused && ranges.some((range) => range.from <= to && range.to >= from);

  tree.iterate({
    ...seen,
    enter: ({ node }) => {
      const attached = ['Link', 'Image'].includes(node.name) ? markAttachment(state, node) : [];

      if (attached.length > 0) {
        found.push(...attached);

        return false;
      }

      const marks = drawers.get(node.name)?.(node, { state, isTouched }) ?? [];

      found.push(...marks);

      return true;
    },
  });

  // CodeMirror throws when something is drawn in place of the end of a line.
  return found.filter(
    (mark) => mark.kind === 'style' || mark.kind === 'line' || isOneLine(state, mark),
  );
};
