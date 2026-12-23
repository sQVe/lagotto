import MarkdownIt from 'markdown-it';
import type { Token } from 'markdown-it';

import { frontMatter } from './frontMatter.ts';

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
  editPages: number[];
  start: number;
  end: number;
  raw: string;
  parts: Part[];
  style: string;
  page: number;
}

const parser = new MarkdownIt({ html: false });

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
      let text = token.content;

      if (token.type === 'softbreak') {
        text = ' ';
      }

      if (token.type === 'hardbreak') {
        text = '\n';
      }

      if (token.type === 'image') {
        text = '[Image: ' + text + ']';
      }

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

const frontMatterEnd = (lines: string[]) => {
  if (lines[0]?.trimEnd() !== '---') {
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

export const paragraphs = (
  source: string,
  pages: number[],
  edits: Map<number, number>,
): Paragraph[] => {
  const lines = splitLines(source);

  const changes = Array.from(edits);
  const rows: Paragraph[] = [];
  let cursor = 0;
  const counters: number[] = [];

  const add = (start: number, end: number, style: string, parts: Part[], editStart = start) => {
    const raw = lines.slice(start, end).join('\n');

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
    }

    cursor = end;
  };

  const stack: string[] = [];
  let table: Paragraph | undefined;
  let cells = 0;

  const cell = (token: Token) => {
    if (token.type === 'tr_open' && token.map) {
      missing(token.map[0]);
      const style = stack.includes('thead') ? 'tableHead' : 'tableRow';

      const end = style === 'tableHead' ? token.map[1] + 1 : token.map[1];

      add(token.map[0], end, style, []);
      table = rows.at(-1);

      cells = 0;
    }

    if (token.type === 'tr_close') {
      table = undefined;
    }

    if (table && token.type === 'inline') {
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
      return source;
    }

    const text = lines.slice(1, end - 1).join('\n');

    if (text.trim() === '') {
      add(0, end, emptyFrontMatter, [{ text: '', marks: [] }]);

      return '\n'.repeat(end) + lines.slice(end).join('\n');
    }

    const fields = frontMatter(text);

    if (fields === null) {
      return source;
    }

    const style = fields ? 'yamlTable' : 'frontmatter';
    const parts = (fields ?? [text]).map((value) => ({ text: value, marks: [] }));

    add(0, end, style, parts);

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

  for (const token of parser.parse(bodySource(), {})) {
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
      add(start, limit, style, inline(token.children ?? []));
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
