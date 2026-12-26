import { expect, test } from 'vitest';

import { assignCommented, compareDocuments, contextRows } from './markdown.ts';
import type { Row } from './markdown.ts';
import { reconstruct } from './reconstruct.ts';

test('rebuilds both sides across split replacement pages and distant hunks', () => {
  const result = reconstruct('a\nb\nc\nd\ne\n', [
    '@@ -1,1 +1,1 @@\n-a\n+A\n',
    '@@ -2,1 +2,1 @@\n-b\n+B\n',
    '@@ -5,1 +5,1 @@\n-e\n+E\n',
  ]);

  expect(result.after).toBe('A\nB\nc\nd\nE\n');
  expect(result.pages).toEqual([0, 1, 1, 1, 2]);
});

test('marks only the changed word and folds distant paragraphs', () => {
  const base = 'Intro.\n\nOne.\n\nTwo.\n\nThree.\n\nRead the old guide.\n';

  const rows = compareDocuments(
    reconstruct(base, ['@@ -9 +9 @@\n-Read the old guide.\n+Read the new guide.\n']),
  );

  const edits = rows
    .at(-1)
    ?.parts.filter((p) => p.tag === 'ins' || p.tag === 'del')
    .map((p) => p.text);

  expect(edits).toEqual(['old', 'new']);

  const folded = contextRows(rows, new Set());
  const open = contextRows(rows, new Set(rows.keys()));
  expect(folded.some((row) => row.gap)).toBe(true);
  expect(open.some((row) => row.gap)).toBe(false);
});

const replacement = (before: string, after: string) => {
  const left = before.split('\n');
  const right = after.split('\n');

  return (
    '@@ -1,' +
    left.length +
    ' +1,' +
    right.length +
    ' @@\n-' +
    left.join('\n-') +
    '\n+' +
    right.join('\n+') +
    '\n'
  );
};

test('signals changed destinations, comments and reflows that prose can conceal', () => {
  for (const [a, b] of [
    ['[doc](a)', '[doc](b)'],
    ['<!-- old -->', '<!-- new -->'],
    ['one two', 'one\ntwo'],
    ['one two three', 'one\ntwo\nthree'],
  ] as const) {
    const rows = compareDocuments(reconstruct(a + '\n', [replacement(a, b)]));

    expect(rows.some((row) => row.hidden)).toBe(true);
  }
});

test('keeps fenced code literal and table rows separate while comparing formatted words', () => {
  const text = '| A | B |\n|---|---|\n| x | y |\n\n```ts\n  const y = 1;\n```\n';

  const rows = compareDocuments(
    reconstruct(text, [
      '@@ -3 +3 @@\n-| x | y |\n+| x | **z** |\n',
      '@@ -6 +6 @@\n-  const y = 1;\n+  const y = 2;\n',
    ]),
  );

  expect(rows.find((row) => row.style === 'tableRow')?.parts).toContainEqual(
    expect.objectContaining({ text: 'z', marks: ['strong'], tag: 'ins' }),
  );

  expect(rows.find((row) => row.style === 'pre')?.parts[0]?.text).toBe('  const y = ');
});

test('flags a separate whitespace-only hunk alongside a visible edit', () => {
  const rows = compareDocuments(
    reconstruct('one\n\ntwo\n\nthree\n', ['@@ -1 +1 @@\n-one\n+new\n', '@@ -4 +4 @@\n-\n+  \n']),
  );

  expect(rows.find((row) => row.page === 1 && row.hidden)).toBeDefined();
});

test('keeps table headers and ordered list numbers when opening distant context', () => {
  const body = Array.from({ length: 12 }, (_, i) => '| row ' + i + ' |').join('\n');
  const base = '3. Start\n4. Stop\n\n| Title |\n| --- |\n' + body + '\n';

  const rows = compareDocuments(
    reconstruct(base, ['@@ -17 +17 @@\n-| row 11 |\n+| row twelve |\n']),
  );

  expect(rows[1]?.bullet).toBe('4.');
  const visible = contextRows(rows, new Set());
  expect(visible.some((row) => !row.gap && row.style === 'tableHead')).toBe(true);
});

test('resolves a reference outside the hunk and preserves inline code on insertion', () => {
  const source = 'Use [the guide][g].\n\nMore text.\n\n[g]: https://example.org/guide\n';

  const rows = compareDocuments(
    reconstruct(source, [
      '@@ -1 +1 @@\n-Use [the guide][g].\n+Use [the guide][g] with `pnpm dev`.\n',
    ]),
  );

  expect(rows[0]?.parts).toContainEqual(
    expect.objectContaining({ text: 'the guide', href: 'https://example.org/guide' }),
  );

  expect(rows[0]?.parts).toContainEqual(
    expect.objectContaining({ text: 'pnpm dev', marks: ['code'], tag: 'ins' }),
  );
});

test('rejects a patch that does not match the snapshot', () => {
  expect(() => reconstruct('different\n', ['@@ -1 +1 @@\n-old\n+new\n'])).toThrow(
    'Use source for this document',
  );
});

test('reconstructs additions, deletions and missing final newlines', () => {
  const added = reconstruct('', ['@@ -0,0 +1 @@\n+first\n\\ No newline at end of file\n']);
  expect(added.after).toBe('first');
  expect(compareDocuments(added)[0]?.parts[0]?.tag).toBe('ins');
  const deleted = reconstruct('first\n', ['@@ -1 +0,0 @@\n-first\n']);
  expect(deleted.after).toBe('');
  expect(compareDocuments(deleted)[0]?.parts[0]?.tag).toBe('del');
});

test('insertion pages and deletion-only tails preserve exact snapshot text', () => {
  const base = 'one\ntwo\n';
  expect(reconstruct(base, ['@@ -1,0 +2 @@\n+x\n']).after).toBe('one\nx\ntwo\n');

  expect(
    reconstruct(base, [
      '@@ -1 +1 @@\n-one\n+x\n\\ No newline at end of file\n',
      '@@ -2 +1,0 @@\n-two\n',
    ]).after,
  ).toBe('x');
});

test('distinguishes hidden destinations and titles from shifts in inline formatting', () => {
  for (const [a, b, hidden] of [
    ['[a](u) [b](v)', '[x](u) [a](v) [b](z)', true],
    ['![logo](a) here', '![logo](b) there', true],
    ['[a](u "a") here', '[a](u "b") there', true],
    ['Read [docs](u)', 'Read `v2` [docs](u)', false],
  ] as const) {
    const rows = compareDocuments(reconstruct(a + '\n', ['@@ -1 +1 @@\n-' + a + '\n+' + b + '\n']));
    expect(rows[0]?.hidden).toBe(hidden);
  }
});

test('reports whitespace changes even in a visible edit page', () => {
  const rows = compareDocuments(
    reconstruct('one\n\ntwo\n', ['@@ -1,3 +1,3 @@\n-one\n-\n+new\n+   \n two\n']),
  );

  expect(rows.some((row) => row.hidden)).toBe(true);
});

test('pairs like blocks after an inserted heading and retains empty table cells', () => {
  const rows = compareDocuments(
    reconstruct('the old guide\n', [
      '@@ -1 +1,3 @@\n-the old guide\n+## Intro\n+\n+the new guide\n',
    ]),
  );

  expect(rows[1]?.parts[0]?.text).toBe('the ');

  const table = compareDocuments(
    reconstruct('', ['@@ -0,0 +1,3 @@\n+| a | b |\n+|---|---|\n+| | x |\n']),
  );

  expect(table.at(-1)?.parts[0]?.text).toBe('\t');
});

test('a single fence insertion leaves the rest folded', () => {
  const base =
    '```\n' + Array.from({ length: 200 }, (_, i) => 'line ' + i + '\n').join('') + '```\n';

  const rows = compareDocuments(reconstruct(base, ['@@ -1,0 +2 @@\n+new\n']));
  expect(rows.filter((row) => row.changed)).toHaveLength(1);
  const visible = contextRows(rows, new Set());
  expect(visible.some((row) => row.gap)).toBe(true);
});

test('keeps context local after widely separated deletions', () => {
  const base = Array.from({ length: 100 }, (_, i) => 'p' + i + '\n\n').join('');

  const deleted = base
    .split('\n')
    .slice(0, 80)
    .map((line) => '-' + line + '\n')
    .join('');

  const rows = compareDocuments(
    reconstruct(base, ['@@ -1,80 +0,0 @@\n' + deleted, '@@ -121 +40,0 @@\n-p60\n']),
  );

  const visible = contextRows(rows, new Set());
  expect(visible.filter((row) => !row.changed && !row.gap).length).toBeLessThan(9);
});

test('links a multiline edit to its actual page', () => {
  const rows = compareDocuments(
    reconstruct('a\n\none\ntwo\nthree\n', [
      '@@ -1 +1 @@\n-a\n+A\n',
      '@@ -5 +5 @@\n-three\n+THREE\n',
    ]),
  );

  expect(rows).toHaveLength(2);
  expect(rows[1]?.page).toBe(1);
});

const textOfChanged = (rows: Row[]) => {
  const changed = rows.filter((row) => row.changed);

  return changed.map(({ parts }) => parts.map(({ text }) => text).join(''));
};

test('marks the block that changed below a carriage return on its own', () => {
  const base = 'Loading 10%\r50%\r100%.\n\nOne.\n\nTwo words.\n';
  const rows = compareDocuments(reconstruct(base, ['@@ -5 +5 @@\n-Two words.\n+Two terms.\n']));

  expect(textOfChanged(rows)).toEqual(['Two wordsterms.']);
});

test('marks the changed word when only carriage returns end the lines', () => {
  const base = '# Title\r\rOne.\r\rTwo words.\r';
  const after = '# Title\r\rOne.\r\rTwo terms.\r';
  const noNewline = '\n\\ No newline at end of file\n';
  const patch = '@@ -1 +1 @@\n-' + base + noNewline + '+' + after + noNewline;
  const rows = compareDocuments(reconstruct(base, [patch]));

  expect(textOfChanged(rows)).toEqual(['Title  One.  Two wordsterms.']);
});

test('distinguishes added and deleted rules and bounds word comparisons to each block', () => {
  const added = compareDocuments(reconstruct('', ['@@ -0,0 +1 @@\n+---\n']));
  const deleted = compareDocuments(reconstruct('***\n', ['@@ -1 +0,0 @@\n-***\n']));
  expect(added[0]?.parts[0]?.tag).toBe('ins');
  expect(deleted[0]?.parts[0]?.tag).toBe('del');
  const before = 'old '.repeat(350);
  const after = 'new '.repeat(350);

  const rows = compareDocuments(
    reconstruct(before + '\n', ['@@ -1 +1 @@\n-' + before + '\n+' + after + '\n']),
  );

  expect(rows.map((row) => row.parts[0]?.tag)).toEqual(['del', 'ins']);
});

test('shows rewritten ADR paragraphs as separate intact blocks despite shared filler words', () => {
  const before =
    'Only the selected patch needs DOM nodes. Very large single files can take longer to render.';

  const after =
    'The number of mounted rows is independent of the total patch size. We depend on Pierre’s shadow DOM for hit testing. Highlighting starts afresh at page boundaries, so a multiline token can lose its syntax color. Copying a large selection can require reading many pages.';

  const rows = compareDocuments(
    reconstruct(before + '\n', ['@@ -1 +1 @@\n-' + before + '\n+' + after + '\n']),
  );

  expect(rows.map((row) => row.block)).toEqual(['del', 'ins']);

  const texts = rows.map((row) => {
    const parts = row.parts.map((part) => part.text);

    return parts.join('');
  });

  expect(texts).toEqual([before, after]);
});

test('keeps focused phrase edits inline while marking all of a new document at block level', () => {
  const rows = compareDocuments(
    reconstruct('Keep the old local copy.\n', [
      '@@ -1 +1 @@\n-Keep the old local copy.\n+Keep the new remote copy.\n',
    ]),
  );

  expect(rows).toHaveLength(1);
  expect(rows[0]?.block).toBeUndefined();

  const changed = rows[0]?.parts.filter((part) => Boolean(part.tag)).map((part) => part.text);
  expect(changed).toEqual(['old local', 'new remote']);

  const added = compareDocuments(
    reconstruct('', ['@@ -0,0 +1,3 @@\n+# New guide\n+\n+Use **this** command.\n']),
  );

  expect(added.map((row) => row.block)).toEqual(['ins', 'ins']);
});

test('flags concealed changes alongside word edits', () => {
  for (const [a, b] of [
    ['[![logo](a)](old) here', '[![logo](a)](new) there'],
    ['[](old) here', '[](new) there'],
    ['Read **important** text.', 'Read important prose.'],
    ['```js\nline\n```', '```ts\nedit\n```'],
    ['old', 'new\n\n```ts\n```'],
  ] as const) {
    const patch = replacement(a, b);

    const rows = compareDocuments(reconstruct(a + '\n', [patch]));

    expect(
      rows.some((row) => row.hidden),
      a,
    ).toBe(true);
  }
});

test('covers multiple edits in one paragraph and locates its trailing deletion', () => {
  const base = 'one\n\na\nb\nc\nd\n';
  const first = '@@ -1 +1 @@\n-one\n+ONE\n';
  const last = '@@ -6 +5,0 @@\n-d\n';
  const rows = compareDocuments(reconstruct(base, [first, last]));
  expect(rows).toHaveLength(2);
  expect(rows[1]?.page).toBe(1);
  const many = compareDocuments(reconstruct(base, [first, '@@ -3 +3 @@\n-a\n+A\n', last]));
  expect(many).toHaveLength(2);
});

test('keeps the words between two small edits and explains destination changes', () => {
  const old = 'Read the old guide before you run the second command. See [help](a).';
  const next = 'Read the new guide before you run the first command. See [help](b).';

  const rows = compareDocuments(
    reconstruct(old + '\n', ['@@ -1 +1 @@\n-' + old + '\n+' + next + '\n']),
  );

  const changes = rows[0]?.parts.filter((part) => Boolean(part.tag)).map((part) => part.text);
  expect(changes).toEqual(['old', 'new', 'second', 'first']);
  expect(rows[0]?.parts.find((part) => part.text === 'help')?.tooltip).toContain('a → b');
});

test('pairs an edited paragraph even when another paragraph is inserted above it', () => {
  const old = 'Read the old guide before starting the server.';
  const next = 'Read the new guide before starting the server.';
  const patch = '@@ -1 +1,3 @@\n-' + old + '\n+Authentication is now optional.\n+\n+' + next + '\n';
  const rows = compareDocuments(reconstruct(old + '\n', [patch]));
  expect(rows).toHaveLength(2);
  expect(rows[0]?.block).toBe('ins');
  expect(rows[1]?.parts.find((part) => part.tag === 'ins')?.text).toBe('new');
});

test('plain fenced code needs no source warning on insertion or deletion', () => {
  const fence = '```\nconst x = 1;\n```\n';
  const added = reconstruct('', ['@@ -0,0 +1,3 @@\n+```\n+const x = 1;\n+```\n']);
  const deleted = reconstruct(fence, ['@@ -1,3 +0,0 @@\n-```\n-const x = 1;\n-```\n']);

  for (const snapshot of [added, deleted]) {
    const rows = compareDocuments(snapshot);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ style: 'pre', hidden: false });
  }
});

test('syntax-only rule changes keep the separator and flag the source edit', () => {
  const rows = compareDocuments(reconstruct('---\n', ['@@ -1 +1 @@\n----\n+***\n']));
  expect(rows[0]).toMatchObject({ style: 'rule', hidden: true, parts: [{ text: '' }] });
});

test('describes adding and removing a link without blank destinations', () => {
  const plain = 'Read docs here.';
  const linked = 'Read [docs](https://a.example) here.';

  for (const [a, b, action] of [
    [plain, linked, 'added'],
    [linked, plain, 'removed'],
  ] as const) {
    const rows = compareDocuments(reconstruct(a + '\n', ['@@ -1 +1 @@\n-' + a + '\n+' + b + '\n']));

    expect(rows[0]?.parts.find((part) => part.text === 'docs')?.tooltip).toBe(
      'Link ' + action + ': https://a.example',
    );
  }
});

test('keeps changeset front matter literal without a leading rule or a heading', () => {
  const patch = "@@ -0,0 +1,5 @@\n+---\n+'lagotto': minor\n+---\n+\n+Review **this**.\n";
  const rows = compareDocuments(reconstruct('', [patch]));
  expect(rows.map((row) => row.style)).toEqual(['yamlTable', 'p']);
  expect(rows[0]?.parts.map((part) => part.text)).toEqual(['lagotto', '\n', 'minor']);

  expect(rows[1]?.parts).toContainEqual(
    expect.objectContaining({ text: 'this', marks: ['strong'] }),
  );
});

test.for([
  ['---\n---\n', '+---\n+---\n', 2],
  ['---\n\n---\n', '+---\n+\n+---\n', 3],
] as const)('takes %j at the top for front matter without content', ([, added, lines]) => {
  const patch = '@@ -0,0 +1,' + (lines + 2) + ' @@\n' + added + '+\n+Text\n';
  const rows = compareDocuments(reconstruct('', [patch]));

  expect(rows.map((row) => row.style)).toEqual(['emptyFrontmatter', 'p']);
  expect(rows[0]).toMatchObject({ block: 'ins', hidden: false });
});

test('shows front matter that stays without content after an edit', () => {
  const rows = compareDocuments(
    reconstruct('---\n---\n\nText\n', ['@@ -1,2 +1,3 @@\n ---\n+\n ---\n']),
  );

  expect(rows[0]).toMatchObject({ style: 'emptyFrontmatter', changed: true });
  expect(rows[0]?.parts).toHaveLength(1);
});

test('keeps ordinary thematic breaks around prose', () => {
  const patch = '@@ -0,0 +1,5 @@\n+---\n+\n+Hello there\n+\n+---\n';
  const rows = compareDocuments(reconstruct('', [patch]));
  expect(rows.map((row) => row.style)).toEqual(['rule', 'p', 'rule']);
});

test('presents simple YAML as column headings and values while keeping nested YAML literal', () => {
  const simple = compareDocuments(
    reconstruct('', ["@@ -0,0 +1,4 @@\n+---\n+'lagotto': minor\n+title: Review\n+---\n"]),
  );

  expect(simple[0]?.parts.map((part) => part.text)).toEqual([
    'lagotto',
    '\t',
    'title',
    '\n',
    'minor',
    '\t',
    'Review',
  ]);

  const nested = compareDocuments(
    reconstruct('', ['@@ -0,0 +1,4 @@\n+---\n+project:\n+  name: Lagotto\n+---\n']),
  );

  expect(nested[0]?.parts[0]?.text).toBe('project:\n  name: Lagotto');
});

test('shows simple YAML with Windows line endings as the same table', () => {
  const rows = compareDocuments(
    reconstruct('', ['@@ -0,0 +1,4 @@\n+---\r\n+title: Keys\r\n+owner: Ada\r\n+---\r\n']),
  );

  const texts = rows[0]?.parts.map((part) => part.text);

  expect(texts).toEqual(['title', '\t', 'owner', '\n', 'Keys', '\t', 'Ada']);
});

test('keeps moved YAML values in their own columns', () => {
  const rows = compareDocuments(
    reconstruct('---\na: patch\nb: minor\n---\n', [
      '@@ -2,2 +2,2 @@\n-a: patch\n-b: minor\n+a: minor\n+b: major\n',
    ]),
  );

  for (const row of rows) {
    expect(row.parts.filter((part) => part.text === '\t')).toHaveLength(2);
  }
});

test('retains Markdown between thematic breaks even when it contains a colon', () => {
  const rows = compareDocuments(
    reconstruct('', [
      '@@ -0,0 +1,7 @@\n+---\n+\n+Intro text.\n+\n+Note: watch out.\n+Heading\n+---\n',
    ]),
  );

  expect(rows[0]?.style).toBe('rule');
  expect(rows.at(-1)?.style).toBe('h2');
});

test('keeps the newline of the retained prefix after deleting an unterminated tail', () => {
  const snapshot = reconstruct('first\nlast', [
    '@@ -2 +1,0 @@\n-last\n\\ No newline at end of file\n',
  ]);

  expect(snapshot.after).toBe('first\n');
});

test('rejects truncated, misaligned and multiple hunks in a single page', () => {
  for (const patch of [
    '@@ -1,2 +1,2 @@\n-a\n+A\n',
    '@@ -1 +2 @@\n-a\n+A\n',
    '@@ -1 +1 @@\n-a\n+A\n@@ -2 +2 @@\n-b\n+B\n',
    '@@ -1 +1 @@\n-a\n?bad\n+A\n',
  ]) {
    expect(() => reconstruct('a\nb\n', [patch])).toThrow('Use source');
  }
});

test('shows inserted and removed Markdown columns as separate rows', () => {
  const old = '| A | B |\n|---|---|\n| a | b |';
  const next = '| A | X | B |\n|---|---|---|\n| a | x | b |';

  for (const [a, b] of [
    [old, next],
    [next, old],
  ] as const) {
    const patch =
      '@@ -1,3 +1,3 @@\n-' + a.replaceAll('\n', '\n-') + '\n+' + b.replaceAll('\n', '\n+') + '\n';

    const rows = compareDocuments(reconstruct(a + '\n', [patch]));
    const cells = rows.filter((row) => row.style === 'tableRow').map((row) => row.block);
    expect(cells).toEqual(['del', 'ins']);
  }
});

test('flags image destinations and empty headings in an added document', () => {
  const rows = compareDocuments(reconstruct('', ['@@ -0,0 +1,3 @@\n+![logo](/a)\n+\n+#\n']));
  expect(rows[0]?.hidden).toBe(true);
  expect(rows[1]?.hidden).toBe(true);
});

test('recognizes a resolved destination edit even when the link source stays unchanged', () => {
  const rows = compareDocuments(
    reconstruct('Read [docs][g].\n\n[g]: /old\n', ['@@ -3 +3 @@\n-[g]: /old\n+[g]: /new\n']),
  );

  expect(rows[0]?.changed).toBe(true);
  expect(rows[0]?.parts.find((part) => Boolean(part.href))?.tooltip).toContain('/old');
});

test('does not parse indented code as a front matter opener', () => {
  const rows = compareDocuments(
    reconstruct('', ['@@ -0,0 +1,3 @@\n+    ---\n+title: Review\n+---\n']),
  );

  expect(rows[0]?.style).toBe('pre');
});

test('numbers ordered lists from their parsed start across nested lists', () => {
  const rows = compareDocuments(
    reconstruct('', ['@@ -0,0 +1,4 @@\n+3. First\n+   1. Inner\n+   1. Next\n+1. Last\n']),
  );

  expect(rows.map((row) => row.bullet)).toEqual(['3.', '1.', '2.', '4.']);
});

test('flags a closing fence edit beside a visible edit on the same page', () => {
  const rows = compareDocuments(
    reconstruct('old\n\n~~~\nx\n~~~\n', [
      '@@ -1,5 +1,5 @@\n-old\n+new\n \n ~~~\n x\n-~~~\n+~~~~\n',
    ]),
  );

  expect(rows.some((row) => row.hidden)).toBe(true);
});

test('associates paragraph edits with the text after a blank separator', () => {
  const append = reconstruct('old\n\nkeep\n', [
    '@@ -1,3 +1,5 @@\n-old\n+new\n \n keep\n+\n+added\n',
  ]);

  const remove = reconstruct('keep\n\nremoved\n', ['@@ -1,3 +1 @@\n keep\n-\n-removed\n']);

  for (const snapshot of [append, remove]) {
    const rows = compareDocuments(snapshot);
    expect(rows.some((row) => row.hidden)).toBe(false);
    expect(rows.at(-1)?.editPages).toContain(0);
  }
});

test('shows inserted blank code rows without a source-only warning', () => {
  const snapshot = reconstruct('~~~\na\nb\n~~~\n', ['@@ -1,4 +1,5 @@\n ~~~\n a\n+\n b\n ~~~\n']);
  const rows = compareDocuments(snapshot);
  expect(rows.some((row) => row.hidden)).toBe(false);
});

test('groups deleted rows with their rendered table after lines shift above it', () => {
  const base = 'Intro\n\n| A | B |\n|---|---|\n| old | 1 |\n| keep | 2 |\n';

  const patch =
    '@@ -1,6 +1,6 @@\n Intro\n+Extra\n \n | A | B |\n |---|---|\n-| old | 1 |\n | keep | 2 |\n';

  const rows = compareDocuments(reconstruct(base, [patch]));
  const table = rows.filter((row) => row.style.startsWith('table'));
  expect(table.some((row) => row.block === 'del')).toBe(true);
  expect(new Set(table.map((row) => row.tableStart)).size).toBe(1);
});

const signs = { del: ['[-', '-]'], ins: ['{+', '+}'] } as const;

/** The text of each row, with signs around what was removed and added. */
const textWithSigns = (rows: Row[]) =>
  rows.map(({ parts }) => {
    const texts = parts.map(({ tag, text }) => {
      const [start, end] = tag === 'del' || tag === 'ins' ? signs[tag] : ['', ''];

      return start + text + end;
    });

    return texts.join('');
  });

const compareLines = (before: string, after: string) =>
  compareDocuments(reconstruct(before + '\n', ['@@ -1 +1 @@\n-' + before + '\n+' + after + '\n']));

test.for([
  ['Мы ждём быстрый ответ.', 'медленный', 'Мы ждём [-быстрый-]{+медленный+} ответ.'],
  ['Αυτός είναι ο παλιός τρόπος.', 'νέος', 'Αυτός είναι ο [-παλιός-]{+νέος+} τρόπος.'],
  ['זו הדרך הישנה לבדוק.', 'החדשה', 'זו הדרך [-הישנה-]{+החדשה+} לבדוק.'],
  ['यह पुराना तरीका है।', 'नया', 'यह [-पुराना-]{+नया+} तरीका है।'],
  ['これは古い方法です。', '新しい', 'これは[-古い-]{+新しい+}方法です。'],
] as const)('marks the whole word that changed in %s', ([before, word, expected]) => {
  const old = /\[-(.*)-\]/u.exec(expected)?.[1] ?? '';
  const rows = compareLines(before, before.replace(old, word));

  expect(textWithSigns(rows)).toEqual([expected]);
});

test('compares what stands between two signs on its own', () => {
  const rows = compareLines("Don't run app.old_one:1.4.0", "Don't run app.new_one:1.5.0");

  expect(textWithSigns(rows)).toEqual(["Don't run app.[-old_one-]{+new_one+}:1.[-4-]{+5+}.0"]);
});

test.for([
  ['a title', '# Title\n\nold\n'],
  ['front matter', '---\ntitle: Build\n---\n\nold\n'],
  ['code', '    npm start\n\nold\n'],
] as const)('shows %s after a byte order mark as without it', ([, base]) => {
  const line = base.split('\n').length - 1;
  const patch = '@@ -' + line + ' +' + line + ' @@\n-old\n+new\n';

  const shown = (text: string) =>
    compareDocuments(reconstruct(text, [patch])).map(({ style, parts }) => ({ style, parts }));

  expect(shown('\uFEFF' + base)).toEqual(shown(base));
});

test('says that a change is hidden when only the byte order mark goes', () => {
  const rows = compareLines('\uFEFF# Title', '# Title');

  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ style: 'h1', changed: true, hidden: true });
});

test.for([
  ['a line takes the place of a closing fence', '~~~\na\n~~~\n', '@@ -3 +3 @@\n-~~~\n+b\n'],
  ['a closing fence takes the place of a line', '~~~\na\nb\n', '@@ -3 +3 @@\n-b\n+~~~\n'],
  [
    'the last line of a block goes with its closing fence',
    '~~~\na\nb\n~~~\n',
    '@@ -3,2 +3 @@\n-b\n-~~~\n+c\n',
  ],
  [
    'a closing fence goes above another block',
    '~~~\na\n~~~\n\nb c\n\n~~~\nd\n~~~\n',
    '@@ -2,3 +2,2 @@\n a\n-~~~\n \n',
  ],
  ['two blocks become one', '~~~\na\n~~~\n\n~~~\nb\n~~~\n', '@@ -3,3 +3 @@\n-~~~\n-\n-~~~\n+x\n'],
] as const)('says that a change is hidden when %s', ([, base, patch]) => {
  const rows = compareDocuments(reconstruct(base, [patch]));

  expect(rows.some((row) => row.hidden)).toBe(true);
});

test('lines of code move sideways with the others of their block, as wide as the widest', () => {
  const base = '~~~\nold\na longer line\n\t\tb\n~~~\n\n~~~\n古い c\n~~~\n';
  const patch = '@@ -2,2 +2,2 @@\n-old\n a longer line\n+new\n';
  const rows = compareDocuments(reconstruct(base, [patch]));
  const blocks = Map.groupBy(rows, ({ code }) => code);

  const texts = Array.from(blocks, ([code, lines]) => [
    Object.fromEntries(code?.columns ?? []),
    textWithSigns(lines),
  ]);

  expect(texts).toEqual([
    [{ 0: 13, 2: 1 }, ['[-old-]', 'a longer line', '{+new+}', '\t\tb']],
    [{ 0: 6 }, ['古い c']],
  ]);
});

test('gives a commented line to its row, or else to the row above or the first one', () => {
  const base = '\nOne.\n\nTwo.\n\nThree.\n';
  const edit = '@@ -6 +6 @@\n-Three.\n+Last.\n';

  const linesAfter = (line: number) => {
    const rows = compareDocuments(reconstruct(base, [edit]));

    assignCommented(rows, [[line, line]]);

    return rows.flatMap(({ commented, lines }, place) =>
      commented === true ? [[place, lines?.new]] : [],
    );
  };

  expect(linesAfter(4)).toEqual([[1, [[4, 4]]]]);
  expect(linesAfter(5)).toEqual([[1, [[5, 5]]]]);
  expect(linesAfter(1)).toEqual([[0, [[1, 1]]]]);
});
