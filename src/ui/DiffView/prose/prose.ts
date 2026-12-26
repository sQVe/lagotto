import type { Lines } from '../../../core/lineRanges.ts';
import { setTip } from '../../../kit/overlays/Tooltip.ts';
import { pixels, rowHeights } from '../../../kit/style/rowHeights.ts';
import { gapStep } from '../gaps/gaps.ts';
import type { From } from '../gaps/gaps.ts';
import { drawGap } from '../gaps/row.ts';
import type { Read } from '../selection/copiedText.ts';
import type { Passage } from '../selection/passage.ts';
import { pictureRow, renderPictures, svgAddress } from './imagePreview.ts';
import { assignCommented, compareDocuments, contextRows } from './markdown.ts';
import type { CodeBlock, Row } from './markdown.ts';
import { showsWithoutText } from './paragraphs.ts';
import { reconstruct } from './reconstruct.ts';

export interface DocumentView {
  rows: Row[];
  visible: Row[];
  expanded: Set<number>;
  passages: Map<Row, Passage>;
}

export const textOf = ({ parts }: Row): string => parts.map(({ text }) => text).join('');

/** The text that tells a row apart in another diff of the same version, which can strike out other words. */
export const keptTextOf = (row: Row): string => {
  const isRemoved = row.block === 'del';

  return textOf({ ...row, parts: row.parts.filter(({ tag }) => isRemoved || tag !== 'del') });
};

const passages = (visible: Row[]) => {
  const result = new Map<Row, Passage>();
  const rows: string[] = [];

  for (const row of visible) {
    if (row.parts.length === 0) {
      continue;
    }

    result.set(row, { rows, line: rows.length });
    rows.push(textOf(row));
  }

  return result;
};

const pictureView = (before: string | undefined, after: string | undefined): DocumentView => {
  if ([before, after].every((address) => address === undefined || address === '')) {
    throw new Error('No picture to draw');
  }

  const rows = [pictureRow(before, after)];

  return { rows, visible: rows, expanded: new Set(), passages: new Map() };
};

export const loadPictures = async (
  index: number,
  before: Read,
  after: Read,
  signal: AbortSignal,
): Promise<DocumentView> => {
  // The host answers with nothing for a version that does not exist.
  const load = (read: Read) =>
    read(index, signal).then(
      (address) => (address === '' ? undefined : address),
      () => '',
    );

  const [old, next] = await Promise.all([load(before), load(after)]);

  signal.throwIfAborted();

  return pictureView(old, next);
};

export const loadDocument = async (
  index: number,
  file: {
    first: number;
    pages: readonly number[];
    kind?: string;
    image?: boolean;
    commented?: Lines['new'];
  },
  base: Read,
  read: Read,
  signal: AbortSignal,
  expanded = new Set<number>(),
): Promise<DocumentView> => {
  const original = await base(index, signal);

  signal.throwIfAborted();
  const requests = file.pages.map((_, part) => read(file.first + part, signal));
  const patches = await Promise.all(requests);

  signal.throwIfAborted();
  const snapshot = reconstruct(original, patches);

  if (file.image === true) {
    const old = file.kind === 'new' ? undefined : svgAddress(snapshot.base);
    const next = file.kind === 'deleted' ? undefined : svgAddress(snapshot.after);

    return pictureView(old, next);
  }

  const rows = compareDocuments(snapshot);

  if (
    !rows.some(
      (row) => showsWithoutText(row.style) || row.parts.some((part) => part.text.trim().length > 0),
    )
  ) {
    throw new Error('No visible Markdown');
  }

  assignCommented(rows, file.commented ?? []);

  const visible = contextRows(rows, expanded);

  return { rows, expanded, visible, passages: passages(visible) };
};

export const reveal = (view: DocumentView, first: number, last: number): void => {
  for (let i = first; i <= last; i++) {
    view.expanded.add(i);
  }

  view.visible = contextRows(view.rows, view.expanded);
  view.passages = passages(view.visible);
};

/** The rows that a button of a gap opens. An arrow opens whole blocks until that is enough lines. */
export const rowsToOpen = (
  { rows }: DocumentView,
  { first, last }: NonNullable<Row['gap']>,
  from: From,
): { readonly first: number; readonly last: number } => {
  const hidden = rows.slice(first, last + 1);

  if (from === 'above') {
    const enough = (hidden[0]?.start ?? 0) + gapStep;
    const rest = hidden.findIndex(({ start }) => start >= enough);

    return { first, last: rest === -1 ? last : first + rest - 1 };
  }

  if (from === 'below') {
    const enough = (hidden.at(-1)?.end ?? 0) - gapStep;

    return { first: first + hidden.findLastIndex(({ end }) => end <= enough) + 1, last };
  }

  return { first, last };
};

const indent = 16;
const phrasing = new Set(['em', 'strong', 's', 'code', 'a']);

const appendPart = (cell: HTMLElement, part: Row['parts'][number]) => {
  let target: HTMLElement = cell;

  for (const mark of part.marks) {
    if (!phrasing.has(mark)) {
      continue;
    }

    const child = document.createElement(mark);

    if (mark === 'a' && part.href !== undefined) {
      setTip(child, part.href);
      child.setAttribute('aria-description', part.href);
    }

    target.append(child);
    target = child;
  }

  if (part.tag === 'del' || part.tag === 'ins') {
    const change = document.createElement(part.tag);

    target.append(change);
    target = change;
  }

  if (part.tooltip !== undefined) {
    const detail = document.createElement('span');

    detail.className = 'attributeEdit';
    setTip(detail, part.tooltip);
    detail.tabIndex = 0;
    detail.setAttribute('aria-description', part.tooltip);
    target.append(detail);
    target = detail;
  }

  target.append(part.text);
};

const metadataTable = (row: Row) => {
  const table = document.createElement('table');

  table.setAttribute('aria-label', 'Front matter');
  let line = table.insertRow();
  let cell: HTMLElement = document.createElement('th');

  line.append(cell);

  for (const part of row.parts) {
    if (part.text === '\t' || part.text === '\n') {
      cell.append(part.text);

      if (part.text === '\n') {
        line = table.insertRow();
      }

      const tag = line.rowIndex === 0 ? 'th' : 'td';

      cell = document.createElement(tag);
      line.append(cell);
    } else {
      appendPart(cell, part);
    }
  }

  return table;
};

/** At least as wide as the widest line, whatever width the reader gives a tab. */
const codeWidth = ({ columns }: CodeBlock) => {
  const widths = Array.from(
    columns,
    ([tabs, letters]) => '(' + letters + ' + ' + tabs + ' * var(--size-tab)) * 1ch',
  );

  return 'max(' + widths.join(', ') + ')';
};

const drawnLines = new WeakMap<CodeBlock, Set<HTMLElement>>();

/** Lets Tab stop at one line of a block on screen, because the others move along with it. */
const shareTabStop = (element: HTMLElement, block: CodeBlock, signal: AbortSignal) => {
  const drawn = drawnLines.get(block) ?? new Set();

  if (drawn.size > 0) {
    element.tabIndex = -1;
  }

  drawn.add(element);
  drawnLines.set(block, drawn);

  signal.addEventListener('abort', () => {
    drawn.delete(element);

    const [next] = drawn;

    // Without the attribute, the browser stops there only when the line can move.
    next?.removeAttribute('tabindex');
  });
};

const shape = (element: HTMLElement, row: Row, signal: AbortSignal) => {
  if (row.style.includes('li')) {
    element.style.paddingInlineStart = String(row.style.split('li').length * indent) + 'px';
  }

  if (row.code) {
    element.style.setProperty('--code-width', codeWidth(row.code));
    shareTabStop(element, row.code, signal);
  }
};

const content = (row: Row, signal: AbortSignal) => {
  const element = document.createElement('div');

  element.className = 'prose';
  element.dataset.style = row.style;

  if (row.style === 'yamlTable') {
    element.append(metadataTable(row));

    return element;
  }

  if (row.style === 'rule') {
    element.setAttribute('role', 'separator');
    const change = row.parts[0]?.tag;

    if (change !== undefined) {
      const label = change === 'ins' ? 'Added rule' : 'Deleted rule';

      element.setAttribute('aria-label', label);
    }
  }

  if (row.bullet !== undefined) {
    element.dataset.bullet = row.bullet;
  }

  shape(element, row, signal);

  if (/^h[1-6]$/u.test(row.style)) {
    element.setAttribute('role', 'heading');
    element.setAttribute('aria-level', row.style.slice(1));
  }

  let cell: HTMLElement = element;

  if (row.style.startsWith('table')) {
    element.setAttribute('role', 'row');
    cell = document.createElement('span');
    element.append(cell);
  }

  for (const part of row.parts) {
    if (cell !== element && part.text === '\t') {
      cell.append('\t');
      cell = document.createElement('span');
      element.append(cell);

      continue;
    }

    appendPart(cell, part);
  }

  return element;
};

export const renderRow = (
  node: HTMLElement,
  row: Row,
  open: (from: From) => void,
  signal: AbortSignal,
): void => {
  if (row.pictures) {
    node.className = 'page pictures';
    renderPictures(node, row.pictures, signal);

    return;
  }

  if (row.gap) {
    const { first, trailing } = row.gap;
    const next = row.start + 1;
    const lines = row.end - row.start;

    node.className = 'page gapRow';
    // A height of its own would look like the place kept for a page that is not drawn yet.
    node.style.minHeight = pixels(rowHeights.gap);
    drawGap(node, { next, lines, above: first > 0, below: !trailing, inBlocks: true }, open);

    return;
  }

  node.className = 'page documentRow';

  if (row.block) {
    node.dataset.change = row.block;
    node.setAttribute('role', 'group');
    const label = row.block === 'ins' ? 'Added' : 'Deleted';

    node.setAttribute('aria-label', label);
  } else if (row.changed) {
    node.classList.add('edited');
  }

  if (row.parts.length > 0) {
    const text = document.createElement('div');

    text.className = 'rowText';
    text.append(content(row, signal));
    node.append(text);
  }
};
