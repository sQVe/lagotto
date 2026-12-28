import type { Read } from '../src/ui/DiffView/selection/copiedText.ts';
import { viewport } from '../src/ui/DiffView/viewport.ts';

const pane = document.createElement('div');

const file = {
  path: 'example.ts',
  first: 0,
  pages: [1, 1, 1],
  kind: 'new',
  label: 'Added',
  additions: 3,
  deletions: 0,
};

const words = 60;
const offset = 120;
const timeout = 5000;
const pending = { aborted: false };

const read: Read = async (index, signal) => {
  if (index === 2) {
    return new Promise<string>((_resolve, reject) => {
      signal?.addEventListener('abort', () => {
        pending.aborted = true;
        reject(new Error('Closed'));
      });
    });
  }

  return '@@ -0,0 +' + (index + 1) + ' @@\n+' + 'wide line '.repeat(words) + '\n';
};

const until = (done: () => boolean) =>
  new Promise<void>((resolve, reject) => {
    const end = performance.now() + timeout;

    const check = () => {
      if (done()) {
        resolve();
      } else if (performance.now() > end) {
        reject(new Error('Timed out waiting for synchronized pages'));
      } else {
        requestAnimationFrame(check);
      }
    };

    check();
  });

pane.className = 'reviewPane';
pane.style.cssText = 'position:fixed;inset:0;width:800px;height:500px';
document.body.append(pane);

const empty = () => Promise.resolve('');

const style = { font: '', textSize: 13, tabWidth: 4 };

const others = {
  base: empty,
  before: empty,
  after: empty,
  old: () => Promise.resolve({ lines: 0, headings: [] }),
  hidden: empty,
  attachments: {
    attach: () => Promise.reject(new Error('This page keeps no files.')),
    readPicture: empty,
  },
};

const view = viewport(
  pane,
  [file],
  { page: read, ...others },
  {
    active: () => undefined,
    passedEnd: () => undefined,
    reached: () => undefined,
    closed: () => undefined,
    shown: () => undefined,
    layout: () => undefined,
    copying: () => undefined,
    placed: () => undefined,
    offering: () => undefined,
    turned: () => undefined,
    unchanged: () => undefined,
    skipped: () => undefined,
    passed: () => undefined,
    escaped: () => undefined,
    located: () => undefined,
    named: () => undefined,
    whitespace: () => undefined,
    lines: () => undefined,
    commented: () => undefined,
    uncommented: () => undefined,
    pressedComment: () => undefined,
    putOff: () => undefined,
  },
  {
    listed: [0],
    viewed: [],
    finishing: [],
    parts: [],
    cleared: [],
    changed: [],
    newer: [],
    updated: [],
    rendered: true,
    layout: 'split',
    wrap: false,
    ...style,
    hideWhitespace: true,
    exposed: [],
    comments: [],
    commentKey: 'shiftEnter',
  },
);

const columns = () =>
  Array.from(pane.querySelectorAll('diffs-container'), (host) =>
    host.shadowRoot?.querySelector<HTMLElement>('pre > code'),
  );

try {
  await until(
    () => columns().filter((code) => code?.textContent.includes('wide line') === true).length === 2,
  );

  const [first, second] = columns();

  if (!first || !second) {
    throw new Error('Missing diff pages');
  }

  first.scrollLeft = offset;
  await until(() => second.scrollLeft === offset);
} finally {
  view.close();
  pane.remove();
}

if (!pending.aborted) {
  throw new Error('Closing the viewport did not cancel its pending page');
}

// Verify that diffs larger than the main-thread highlight limit render highlighted spans via workers.
const largePane = document.createElement('div');
const largeLines = 450;
const commentPadding = 30;

const largePatch =
  '@@ -0,0 +1,' +
  largeLines +
  ' @@\n' +
  Array.from(
    { length: largeLines },
    (_, index) =>
      '+export const item' +
      index +
      ': string = "value-' +
      index +
      '";\t// comment ' +
      'x'.repeat(commentPadding),
  ).join('\n') +
  '\n';

const largeFile = {
  path: 'worker-check.ts',
  first: 0,
  pages: [largeLines],
  kind: 'new',
  label: 'Added',
  additions: largeLines,
  deletions: 0,
};

largePane.className = 'reviewPane';
largePane.style.cssText = 'position:fixed;inset:0;width:800px;height:500px';
document.body.append(largePane);

const largeView = viewport(
  largePane,
  [largeFile],
  { page: () => Promise.resolve(largePatch), ...others },
  {
    active: () => undefined,
    passedEnd: () => undefined,
    reached: () => undefined,
    closed: () => undefined,
    shown: () => undefined,
    layout: () => undefined,
    copying: () => undefined,
    placed: () => undefined,
    offering: () => undefined,
    turned: () => undefined,
    unchanged: () => undefined,
    skipped: () => undefined,
    passed: () => undefined,
    escaped: () => undefined,
    located: () => undefined,
    named: () => undefined,
    whitespace: () => undefined,
    lines: () => undefined,
    commented: () => undefined,
    uncommented: () => undefined,
    pressedComment: () => undefined,
    putOff: () => undefined,
  },
  {
    listed: [0],
    viewed: [],
    finishing: [],
    parts: [],
    cleared: [],
    changed: [],
    newer: [],
    updated: [],
    rendered: true,
    layout: 'split',
    wrap: true,
    ...style,
    hideWhitespace: true,
    exposed: [],
    comments: [],
    commentKey: 'shiftEnter',
  },
);

const linesDrawn = () => {
  const shadow = largePane.querySelector('diffs-container')?.shadowRoot;

  return Array.from(shadow?.querySelectorAll<HTMLElement>('[data-line]') ?? []);
};

const topOf = (line: number, character: number): number => {
  const element = linesDrawn()[line];
  const scroller = largePane.querySelector('.diff');

  if (!element || !scroller) {
    throw new Error('Missing line ' + line);
  }

  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let remaining = character;

  while (walker.nextNode()) {
    const text = walker.currentNode;
    const size = text.textContent?.length ?? 0;

    if (remaining < size) {
      const range = document.createRange();

      range.setStart(text, remaining);
      range.setEnd(text, remaining + 1);

      return range.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    }

    remaining -= size;
  }

  throw new Error('Missing character ' + character);
};

const heldLine = 200;
const rowHeight = 20;
const restingTime = 300;

/** Starts on the second row of a wrapped line, and expects it at the top after each change. */
const checkHeldRow = async () => {
  const scroller = largePane.querySelector('.diff');

  largePane.style.width = '500px';
  await until(() => (linesDrawn()[heldLine]?.offsetHeight ?? 0) > rowHeight);

  let character = 0;

  while (topOf(heldLine, character) < topOf(heldLine, 0) + rowHeight / 2) {
    character++;
  }

  scroller?.scrollBy(0, topOf(heldLine, character));

  const expectHeld = async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, restingTime);
    });

    await until(() => Math.abs(topOf(heldLine, character)) < rowHeight);
  };

  await expectHeld();
  largePane.style.width = '620px';
  await expectHeld();
  largePane.style.width = '440px';
  await expectHeld();
  largeView.choose({ layout: 'split', wrap: false, ...style });
  await expectHeld();
  largeView.choose({ layout: 'split', wrap: true, ...style });
  await expectHeld();

  largeView.choose({ layout: 'split', wrap: true, ...style, textSize: 24 });
  await expectHeld();
  largeView.choose({ layout: 'split', wrap: true, ...style, textSize: 10 });
  await expectHeld();
  largeView.choose({ layout: 'split', wrap: true, ...style, font: 'serif' });
  await expectHeld();
  largeView.choose({ layout: 'split', wrap: true, ...style, tabWidth: 8 });
  await expectHeld();
};

const tokenColors = () => {
  const shadow = largePane.querySelector('diffs-container')?.shadowRoot;

  if (!shadow) {
    return new Set<string>();
  }

  return new Set(
    Array.from(shadow.querySelectorAll('pre > code span'), (span) => getComputedStyle(span).color),
  );
};

try {
  await until(() => tokenColors().size >= 2);
  await checkHeldRow();
} finally {
  largeView.close();
  largePane.remove();
}
