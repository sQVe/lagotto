import MarkdownIt from 'markdown-it';
import type { Token } from 'markdown-it';

import { holdsLine } from '../../../core/lineRanges.ts';
import type { LineRange } from '../../../core/lineRanges.ts';
import { frontMatter } from './frontMatter.ts';
import {
  findLines,
  followText,
  originsIn,
  originsInCell,
  originsOfFields,
  originsOfText,
  shownText,
  writtenCell,
} from './origins.ts';
import type { Origin } from './origins.ts';

export interface Part {
  text: string;
  marks: string[];
  tag?: string;
  href?: string;
  resource?: string;
  tooltip?: string;
}

export interface Paragraph {
  bullet?: string;
  continuesCode?: boolean;
  /** A closing fence that changed, though the block it closes stays. */
  isChangedFence?: boolean;
  editPages: number[];
  start: number;
  end: number;
  raw: string;
  parts: Part[];
  /** Where its text was written, when that is known for all of it. */
  origins?: readonly Origin[];
  style: string;
  page: number;
}

const parser = new MarkdownIt({ html: false });
const piecesOf = followText(parser);

export const splitLines = (text: string): string[] => {
  const before = text.split('\n');

  if (before.at(-1) === '') {
    before.pop();
  }

  return before;
};

const inline = (tokens: Token[]) => {
  const parts: Part[] = [];
  const marks: string[] = [];
  let href = '';

  for (const token of tokens) {
    if (token.nesting === 1) {
      marks.push(token.tag);

      if (token.tag === 'a') {
        const resource = JSON.stringify(token.attrs);

        parts.push({ text: '', marks: [], resource });
        href = String(token.attrGet('href') ?? '');
      }
    } else if (token.nesting === -1) {
      marks.pop();

      if (token.tag === 'a') {
        href = '';
      }
    } else {
      const text = shownText(token);
      const tags = token.type === 'code_inline' ? [...marks, 'code'] : [...marks];

      const target = token.type === 'image' ? JSON.stringify(token.attrs) : '';

      parts.push({ text, marks: tags, href, resource: target });
    }
  }

  return parts;
};

const emptyFrontMatter = 'emptyFrontmatter';

/** Whether a row shows something of its own, and has no text to show. */
export const showsWithoutText = (style: string): boolean =>
  style === 'rule' || style === emptyFrontMatter;

/** Some Windows editors write it first. It is no part of the text, but it takes a column there. */
const byteOrderMark = /^\uFEFF/u;

const frontMatterEnd = (lines: string[]) => {
  if (lines[0]?.replace(byteOrderMark, '').trimEnd() !== '---') {
    return 0;
  }

  const closing = lines.findIndex((line, i) => i > 0 && /^(?:---|\.\.\.)\s*$/u.test(line));

  if (closing === -1) {
    return 0;
  }

  const inside = lines.slice(1, closing);
  const isEmpty = inside.every((line) => line.trim() === '');
  const isMapping = inside.some((line) => /^[^\s:][^:]*:(?:\s|$)/u.test(line));

  return isEmpty || isMapping ? closing + 1 : 0;
};

const place = (row: Paragraph, origins: readonly Origin[] | undefined) => {
  if (origins) {
    row.origins = origins;
  }
};

export const paragraphs = (
  source: string,
  pages: number[],
  edits: Map<number, number>,
  changed: readonly LineRange[],
): Paragraph[] => {
  // Markdown also ends a line at a carriage return, but Git does not. A space keeps each column.
  const readable = source.replaceAll('\r\n', '\n').replaceAll('\r', ' ');
  const lines = splitLines(readable);
  const sourceLines = splitLines(source);

  const changes = Array.from(edits);
  const rows: Paragraph[] = [];
  let cursor = 0;
  const counters: number[] = [];

  const add = (start: number, end: number, style: string, parts: Part[], editStart = start) => {
    const raw = sourceLines.slice(start, end).join('\n');

    const editPages = changes
      .filter(([, line]) => line >= editStart && line < end)
      .map(([id]) => id);

    const page = editPages[0] ?? pages[start] ?? 0;
    const row: Paragraph = { start, end, style, raw, parts, page, editPages };

    if (style.includes('li')) {
      const marker = /^[\s>]*(\d+[.)]|[*+-])\s/u.exec(raw)?.[1];

      if (marker !== undefined) {
        row.bullet = marker.length > 1 ? String(counters.at(-1)) + marker.slice(-1) : '•';
      }
    }

    rows.push(row);
    cursor = end;

    return row;
  };

  const missing = (end: number) => {
    while (cursor < end) {
      const line = lines[cursor];

      if ((line ?? '').trim().length > 0) {
        add(cursor, cursor + 1, 'metadata', []);
      } else {
        cursor++;
      }
    }
  };

  const code = (token: Token, start: number, end: number) => {
    const body = splitLines(token.content);
    const offset = token.type === 'fence' ? 1 : 0;

    const hidden = token.info.trim().length > 0 || body.length === 0;

    if (offset && hidden) {
      add(start, start + 1, 'metadata', []);
    }

    for (const [index, text] of body.entries()) {
      const line = start + offset + index;

      const editStart = index === 0 ? start : line;

      const row = add(line, line + 1, 'pre', [{ text, marks: [] }], editStart);

      row.continuesCode = index > 0;
      place(row, originsOfText(text, lines, line));
    }

    const isClosed = offset > 0 && end - start > offset + body.length;
    const isAsBefore = !holdsLine(changed, start + 1);

    // A whole new or removed block shows that its fences are too.
    if (isClosed && isAsBefore && holdsLine(changed, end)) {
      add(end - 1, end, 'metadata', []).isChangedFence = true;
    }

    cursor = end;
  };

  const stack: string[] = [];
  let table: Paragraph | undefined;
  let cells = 0;
  /** Where the next cell starts in its line. */
  let cellAt = 0;

  const placeCell = (row: Paragraph, { content, children }: Token) => {
    const line = row.start;
    const written = writtenCell(content);
    const column = lines[line]?.indexOf(written, cellAt) ?? -1;

    if (!row.origins || column === -1) {
      delete row.origins;

      return;
    }

    const spot = { line, column };
    const between = cells > 0 ? [{ size: 1, from: spot, to: spot }] : [];

    row.origins = [
      ...row.origins,
      ...between,
      ...originsInCell(content, spot, piecesOf(children ?? [])),
    ];

    cellAt = column + written.length;
  };

  const cell = (token: Token) => {
    if (token.type === 'tr_open' && token.map) {
      missing(token.map[0]);
      const style = stack.includes('thead') ? 'tableHead' : 'tableRow';

      const end = style === 'tableHead' ? token.map[1] + 1 : token.map[1];

      table = add(token.map[0], end, style, []);
      table.origins = [];
      cells = 0;
      cellAt = 0;
    }

    if (token.type === 'tr_close') {
      table = undefined;
    }

    if (table && token.type === 'inline') {
      placeCell(table, token);

      if (cells++ > 0) {
        table.parts.push({ text: '\t', marks: [] });
      }

      table.parts.push(...inline(token.children ?? []));

      return true;
    }

    return false;
  };

  const bodySource = () => {
    const end = frontMatterEnd(lines);

    if (!end) {
      return readable;
    }

    const text = lines.slice(1, end - 1).join('\n');

    if (text.trim() === '') {
      add(0, end, emptyFrontMatter, [{ text: '', marks: [] }]);

      return '\n'.repeat(end) + lines.slice(end).join('\n');
    }

    const fields = frontMatter(text);

    if (fields === null) {
      return readable;
    }

    const style = fields ? 'yamlTable' : 'frontmatter';
    const parts = (fields ?? [text]).map((value) => ({ text: value, marks: [] }));

    const row = add(0, end, style, parts);

    const origins = fields ? originsOfFields(fields, lines, 1) : originsOfText(text, lines, 1);

    place(row, origins);

    return '\n'.repeat(end) + lines.slice(end).join('\n');
  };

  let headingEnd: number | undefined;

  const track = (token: Token) => {
    if (token.type === 'ordered_list_open') {
      counters.push(Number(token.attrGet('start') ?? 1) - 1);
    } else if (token.type === 'ordered_list_close') {
      counters.pop();
    } else if (token.type === 'list_item_open' && stack.at(-1) === 'ol') {
      counters[counters.length - 1] = (counters.at(-1) ?? 0) + 1;
    }

    if (token.type === 'heading_open') {
      headingEnd = token.map?.[1];
    }

    if (token.nesting === 1) {
      stack.push(token.tag);
    }

    if (token.nesting === -1) {
      stack.pop();
    }
  };

  const body = bodySource().replace(byteOrderMark, '');

  for (const token of parser.parse(body, {})) {
    track(token);

    if (cell(token)) {
      continue;
    }

    if (!token.map) {
      continue;
    }

    const [start, end] = token.map;

    if (token.type === 'inline') {
      missing(start);
      const style = stack.join('-');

      const limit = headingEnd ?? end;

      headingEnd = undefined;
      const children = token.children ?? [];
      const row = add(start, limit, style, inline(children));
      const spots = findLines(token.content, lines, start);

      place(row, spots && originsIn(token.content, spots, piecesOf(children)));
    } else if (token.type === 'fence' || token.type === 'code_block') {
      missing(start);
      code(token, start, end);
    } else if (token.type === 'hr') {
      missing(start);
      add(start, end, 'rule', [{ text: '', marks: [] }]);
    }
  }

  missing(lines.length);

  return rows;
};
