import { buttonElement } from './button.ts';
import { pictureRow, renderPictures, svgAddress } from './imagePreview.ts';
import { compareDocuments, contextRows } from './markdown.ts';
import type { Row } from './markdown.ts';
import { reconstruct } from './reconstruct.ts';
import type { Read, Passage } from './selection.ts';
import { setTip } from './Tooltip.ts';

export interface DocumentView {
  rows: Row[];
  visible: Row[];
  expanded: Set<number>;
  passages: Map<Row, Passage>;
}

const passages = (visible: Row[]) => {
  const result = new Map<Row, Passage>();
  const rows: string[] = [];

  for (const row of visible) {
    if (row.parts.length === 0) {
      continue;
    }

    result.set(row, { rows, line: rows.length });
    const text = row.parts.map((part) => part.text).join('');

    rows.push(text);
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
  file: { first: number; pages: readonly number[]; kind?: string; image?: boolean },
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
      (row) => row.style === 'rule' || row.parts.some((part) => part.text.trim().length > 0),
    )
  ) {
    throw new Error('No visible Markdown');
  }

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

const indent = 16;
const step = 4;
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

const content = (row: Row) => {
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
    element.style.paddingInlineStart = String(row.style.split('li').length * indent) + 'px';
  }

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
  expand: (first: number, last: number, upward: boolean) => void,
  signal: AbortSignal,
): void => {
  if (row.pictures) {
    node.className = 'page pictures';
    renderPictures(node, row.pictures, signal);

    return;
  }

  node.className = 'page documentRow';

  if (row.gap) {
    const { first, last, trailing } = row.gap;

    node.classList.add('fold');
    const count = row.end - row.start;
    const label = 'Show ' + count + (count === 1 ? ' line' : ' lines');

    if (first > 0 && last - first >= 2) {
      node.append(
        buttonElement('small', '↓ More below', () => {
          expand(first, Math.min(first + step, last), false);
        }),
      );
    }

    node.append(
      buttonElement('small', label, () => {
        expand(first, last, first === 0);
      }),
    );

    if (!trailing && last - first >= 2) {
      node.append(
        buttonElement('small', '↑ More above', () => {
          expand(Math.max(first, last - step), last, true);
        }),
      );
    }

    return;
  }

  if (row.block) {
    node.dataset.change = row.block;
    node.setAttribute('role', 'group');
    const label = row.block === 'ins' ? 'Added' : 'Deleted';

    node.setAttribute('aria-label', label);
  } else if (row.changed) {
    node.classList.add('edited');
  }

  if (row.parts.length > 0) {
    node.append(content(row));
  }
};
