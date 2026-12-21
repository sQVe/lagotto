import { diffArrays, diffWordsWithSpace } from 'diff';
import MarkdownIt from 'markdown-it';
import type { Token } from 'markdown-it';

interface Part {
  text: string;
  marks: string[];
  tag?: string;
  href?: string;
}

interface Paragraph {
  bullet?: string;
  start: number;
  end: number;
  raw: string;
  parts: Part[];
  style: string;
  page: number;
}

export interface Row extends Paragraph {
  changed: boolean;
  hidden: boolean;
  gap?: { first: number; last: number };
}

interface Snapshot {
  base: string;
  after: string;
  pages: number[];
  oldPages: number[];
  edits: Map<number, number>;
}

const parser = new MarkdownIt({ html: false });
const unsupported = () => new Error('Use source for this document');

const applyLines = (
  lines: string[],
  before: string[],
  output: string[],
  pages: number[],
  oldPages: number[],
  page: number,
) => {
  let ending = true;
  let previous = '';

  for (const line of lines) {
    const marker = line.charAt(0);

    if (marker === '\\') {
      if (previous !== '-') {
        ending = false;
      }

      continue;
    }

    if (!line) {
      continue;
    }

    if (marker === ' ' || marker === '-') {
      if (before[oldPages.length] !== line.slice(1)) {
        throw unsupported();
      }

      oldPages.push(page);
    }

    if (marker === ' ' || marker === '+') {
      output.push(line.slice(1));
      pages.push(page);
      ending = true;
    }

    previous = marker;
  }

  return ending;
};

const splitLines = (text: string) => {
  const before = text.split('\n');

  if (before.at(-1) === '') {
    before.pop();
  }

  return before;
};

export const reconstruct = (base: string, patches: string[]): Snapshot => {
  const before = splitLines(base);
  const output: string[] = [];
  const pages: number[] = [];
  const oldPages: number[] = [];
  const edits = new Map<number, number>();
  let cursor = 0;
  let ending = base.endsWith('\n');

  const keep = (page: number) => {
    oldPages.push(page);
    pages.push(page);
    output.push(before[cursor++] ?? '');
  };

  for (const [page, patch] of patches.entries()) {
    const lines = patch.split('\n');
    const start = lines.findIndex((line) => line.startsWith('@@ '));
    const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)/u.exec(lines[start] ?? '');

    if (!match) {
      throw unsupported();
    }

    const left = Number(match[1]) - (match[2] === '0' ? 0 : 1);

    if (left > before.length) {
      throw unsupported();
    }

    for (let i = cursor; i < left; i++) {
      keep(Math.max(0, page - 1));
    }

    const body = lines.slice(start + 1);
    const changed = body.findIndex((line) => line.startsWith('+') || line.startsWith('-'));

    if (changed !== -1) {
      edits.set(page, output.length + changed);
    }

    ending = applyLines(body, before, output, pages, oldPages, page);
    cursor = oldPages.length;
  }

  if (cursor < before.length) {
    ending = base.endsWith('\n');
  }

  for (let i = cursor; i < before.length; i++) {
    keep(patches.length - 1);
  }

  const newline = ending && output.length > 0;
  const after = output.join('\n') + (newline ? '\n' : '');

  return { base, after, pages, oldPages, edits };
};

const inline = (tokens: Token[]) => {
  const parts: Part[] = [];
  const marks: string[] = [];
  let href = '';

  for (const token of tokens) {
    if (token.nesting === 1) {
      marks.push(token.tag);

      if (token.tag === 'a') {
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

      parts.push({ text, marks: tags, href });
    }
  }

  return parts;
};

const paragraphs = (source: string, pages: number[]) => {
  const lines = splitLines(source);

  const rows: Paragraph[] = [];
  let cursor = 0;

  const add = (start: number, end: number, style: string, parts: Part[]) => {
    const raw = lines.slice(start, end).join('\n');

    const row: Paragraph = { start, end, style, raw, parts, page: pages[start] ?? 0 };

    if (style.includes('li')) {
      row.bullet = /^\s*(\d+[.)])\s/u.exec(raw)?.[1] ?? '•';
    }

    rows.push(row);
    cursor = end;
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
    const chunk = 24;
    const body = token.content.split('\n');

    if (body.at(-1) === '') {
      body.pop();
    }

    const offset = token.type === 'fence' ? 1 : 0;

    for (let i = 0; i < Math.max(body.length, 1); i += chunk) {
      const first = i === 0 ? start : start + offset + i;
      const last = i + chunk >= body.length ? end : start + offset + i + chunk;

      const text = body.slice(i, i + chunk).join('\n');

      add(first, last, 'pre', [{ text, marks: [] }]);
    }
  };

  const stack: string[] = [];
  let table: Paragraph | undefined;

  const cell = (token: Token) => {
    if (token.type === 'tr_open' && token.map) {
      missing(token.map[0]);
      const style = stack.includes('thead') ? 'tableHead' : 'tableRow';

      const end = style === 'tableHead' ? token.map[1] + 1 : token.map[1];

      add(token.map[0], end, style, []);
      table = rows.at(-1);
    }

    if (token.type === 'tr_close') {
      table = undefined;
    }

    if (table && token.type === 'inline') {
      if (table.parts.length > 0) {
        table.parts.push({ text: '\t', marks: [] });
      }

      table.parts.push(...inline(token.children ?? []));

      return true;
    }

    return false;
  };

  for (const token of parser.parse(source, {})) {
    if (token.nesting === 1) {
      stack.push(token.tag);
    }

    if (token.nesting === -1) {
      stack.pop();
    }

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

      add(start, end, style, inline(token.children ?? []));
    } else if (token.type === 'fence' || token.type === 'code_block') {
      missing(start);
      code(token, start, end);
    } else if (token.type === 'hr') {
      missing(start);
      add(start, end, 'rule', []);
    }
  }

  missing(lines.length);

  return rows;
};

const prose = (row: Paragraph) => row.parts.map((part) => part.text).join('');

const spans = (row: Paragraph) => {
  let index = 0;
  let offset = 0;

  return (size: number, tag: string) => {
    let length = size;
    const result: Part[] = [];

    while (length > 0) {
      const part = row.parts[index];

      if (!part) {
        throw unsupported();
      }

      const text = part.text.slice(offset, offset + length);

      result.push({ ...part, text, tag });
      offset += text.length;
      length -= text.length;

      if (offset === part.text.length) {
        offset = 0;
        index++;
      }
    }

    return result;
  };
};

const detail = (old: Paragraph, next: Paragraph) => {
  const parts: Part[] = [];
  const before = prose(old);
  const after = prose(next);
  const words = diffWordsWithSpace(before, after, { maxEditLength: 512 });

  if (!words) {
    throw unsupported();
  }

  const left = spans(old);
  const right = spans(next);

  for (const word of words) {
    const length = word.value.length;

    if (word.removed) {
      parts.push(...left(length, 'del'));
    } else if (word.added) {
      parts.push(...right(length, 'ins'));
    } else {
      left(length, '');
      parts.push(...right(length, ''));
    }
  }

  const comment = old.raw.includes('<!--') || next.raw.includes('<!--');

  const hidden =
    before === after ||
    comment ||
    old.parts.some(
      (part, i) =>
        part.href !== next.parts[i]?.href ||
        part.marks.join(',') !== next.parts[i]?.marks.join(','),
    );

  return { ...next, parts, changed: true, hidden };
};

const whole = (row: Paragraph, tag: string): Row => ({
  ...row,
  changed: true,
  hidden: row.parts.length === 0 || row.raw.includes('<!--'),
  parts: row.parts.map((part) => ({ ...part, tag })),
});

const pair = (rows: Row[], removed: Paragraph[], added: Paragraph[]) => {
  for (const row of added) {
    const old = removed.shift();

    if (old && old.style === row.style) {
      rows.push(detail(old, row));
    } else {
      if (old) {
        rows.push(whole(old, 'del'));
      }

      rows.push(whole(row, 'ins'));
    }
  }
};

export const compareDocuments = ({ base, after, pages, oldPages, edits }: Snapshot): Row[] => {
  const before = paragraphs(base, oldPages);
  const next = paragraphs(after, pages);

  const changes = diffArrays(before, next, {
    comparator: (a, b) => a.raw === b.raw && a.style === b.style,
    maxEditLength: 2048,
  });

  if (!changes) {
    throw unsupported();
  }

  const rows: Row[] = [];
  let removed: Paragraph[] = [];

  for (const change of changes) {
    if (change.removed) {
      removed = change.value;

      continue;
    }

    if (change.added) {
      pair(rows, removed, change.value);
    }

    for (const row of removed) {
      rows.push(whole(row, 'del'));
    }

    removed = [];

    if (!change.added) {
      for (const row of change.value) {
        rows.push({ ...row, changed: false, hidden: false });
      }
    }
  }

  for (const row of removed) {
    rows.push(whole(row, 'del'));
  }

  for (const [page, start] of edits) {
    if (rows.some((row) => row.page === page && row.changed)) {
      continue;
    }

    const at = rows.findIndex((row) => row.start >= start);
    const position = at === -1 ? rows.length : at;

    rows.splice(position, 0, {
      start,
      end: start + 1,
      style: 'metadata',
      parts: [],
      page,
      raw: '',
      changed: true,
      hidden: true,
    });
  }

  return rows;
};

const retainTableHeaders = (rows: Row[], visible: Set<number>) => {
  let head = -1;

  for (const [index, row] of rows.entries()) {
    if (row.style === 'tableHead') {
      head = index;
    }

    if (head >= 0 && row.style === 'tableRow' && visible.has(index)) {
      visible.add(head);
    }
  }
};

const context = (rows: Row[], expanded: Set<number>) => {
  const radius = 3;
  const visible = new Set(expanded);

  for (const [i, row] of rows.entries()) {
    if (!row.changed) {
      continue;
    }

    visible.add(i);

    for (let j = i - 1; j >= 0; j--) {
      if ((rows[j]?.end ?? 0) <= row.start - radius) {
        break;
      }

      visible.add(j);
    }

    for (let j = i + 1; j < rows.length; j++) {
      if ((rows[j]?.start ?? 0) >= row.end + radius) {
        break;
      }

      visible.add(j);
    }
  }

  retainTableHeaders(rows, visible);

  return visible;
};

export const contextRows = (rows: Row[], expanded: Set<number>): Row[] => {
  const visible = context(rows, expanded);
  const result: Row[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];

    if (!row) {
      continue;
    }

    if (visible.has(i)) {
      result.push(row);

      continue;
    }

    const first = i;

    while (i + 1 < rows.length && !visible.has(i + 1)) {
      i++;
    }

    result.push({ ...row, end: rows[i]?.end ?? row.end, parts: [], gap: { first, last: i } });
  }

  return result;
};
