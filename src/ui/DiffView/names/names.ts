import { hasRules } from '../../../core/codeLinks/languages.ts';
import type { Lines } from '../../../core/lineRanges.ts';
import { onMac } from '../../../kit/keyboard/platform.ts';
import { isOnSelection } from '../../../kit/overlays/contextMenu.ts';
import type { Side } from '../layout/place.ts';
import type { FileEntry, Block } from '../layout/reviewLayout.ts';
import type { MatchMarks, Search } from '../matchMarks.ts';
import type { MountedBlocks } from '../mounted.ts';
import { selectionIndex, selectionOf } from '../partMarks/selectionMenu.ts';
import { boundary, linesOf, pageOf } from '../selection/codeRange.ts';
import type { Selected, Within } from '../selection/selection.ts';
import { nameAt, nameIn, nameOf, numbersOf } from './nameAt.ts';
import type { DrawnName } from './nameAt.ts';
import { placeMark } from './placeMark.ts';
import type { NamePlace } from './placeMark.ts';

/** A character of a name, in the version that the reader sees it in, or the first of some lines. */
export interface NameSpot {
  readonly index: number;
  readonly side: Side;
  readonly line: number;
  readonly character: number;
  /** The last of the lines, to ask about the function around them. */
  readonly last?: number;
}

interface Context {
  readonly node: HTMLElement;
  readonly signal: AbortSignal;
  readonly files: readonly Pick<FileEntry, 'path'>[];
  readonly blocks: () => readonly Block[];
  readonly selecting: {
    readonly within: () => Within | undefined;
    readonly selected: () => readonly Selected[];
    readonly hold: () => () => boolean;
    /** Selects some characters of a line, unless that would drop lines that were picked one by one. */
    readonly selectIn: (row: HTMLElement, start: number, end: number) => void;
  };
  readonly mounted: MountedBlocks;
  readonly matches: MatchMarks;
  /** What is selected in each file. */
  readonly aboutPlaces: () => Promise<
    readonly { readonly index: number; readonly covered: { readonly lines: Lines } }[]
  >;
  readonly report: (spot: NameSpot | undefined, wentOn: boolean) => void;
}

/** Finds the name that the reader means, by the pointer or by what is selected. */
export interface Names {
  /** Marks the matches of the search and the name that the reader went to. */
  readonly marks: Pick<MatchMarks, 'drop' | 'show'>;
  /** Marks another name, or none. */
  readonly mark: (next: NamePlace | undefined) => void;
  /** Remembers the name that was just clicked or selected, and says whether there is one. */
  readonly note: () => boolean;
  /** Lets the current match of a search be what the reader means. */
  readonly follow: (search: Search | undefined) => void;
  /** Lets go of the name, because the reader went on. */
  readonly forget: () => void;
  /** Asks about the name that the reader last clicked, selected, went to or searched for. */
  readonly ask: () => void;
}

const highlightName = 'linked-name';

/** How many pixels the pointer can move during a click. */
const stillWithin = 4;

const hasKey = (event: MouseEvent) => (onMac ? event.metaKey : event.ctrlKey);

const keyOf = ({ side, from: { page, line, offset }, to }: Within) =>
  [side, page, line, offset, to].join(' ');

/** The colors of what is no name: words of the language itself, comments and text. */
const plainColors = /--diffs-token-(?:keyword|comment|string)/u;

/** The name of an element has the color of text. */
const beforeElement = /<\/?(?:[\p{ID_Continue}$]+\.)*$/u;

const isCode = ({ row, start }: DrawnName) => {
  const text = boundary(row, start + 1)?.text.parentElement;
  const color = text?.closest('[style*="--diffs-token-"]')?.getAttribute('style');

  return !plainColors.test(color ?? '') || beforeElement.test(row.textContent.slice(0, start));
};

export const diffNames = ({
  node,
  signal,
  files,
  blocks,
  selecting,
  mounted,
  matches,
  aboutPlaces,
  report,
}: Context): Names => {
  const placed = placeMark();
  /** The name to ask about, or the selected lines. */
  let noted: NameSpot | 'lines' | undefined;
  let notedFrom: string | undefined;
  /** Whether the reader went on to something that is no name. */
  let hasGoneOn = false;
  /** Where the pointer is while it is over the diff. */
  let pointer: MouseEvent | undefined;
  let down = { x: 0, y: 0 };
  let linked: HTMLElement | undefined;

  const isRuled = (index: number) => hasRules(files[index]?.path ?? '');

  /** The file of a drawn line, when there are rules for its language. */
  const fileOf = (row: HTMLElement) => {
    const root = row.getRootNode();
    const page = root instanceof ShadowRoot ? pageOf(root.host) : undefined;
    const index = blocks().find((block) => block.page === page)?.index ?? -1;

    return isRuled(index) ? index : undefined;
  };

  const spotOf = (name: DrawnName | undefined): NameSpot | undefined => {
    const index = name && isCode(name) ? fileOf(name.row) : undefined;

    if (!name || index === undefined) {
      return undefined;
    }

    const { left = 0, right } = numbersOf(name.row);
    // An unchanged line is in both versions, and the reader means the one that they review.
    const side = right === undefined ? 'left' : 'right';

    return { index, side, line: right ?? left, character: name.start };
  };

  const pointedName = (event: MouseEvent) => {
    const name = nameAt(event);

    return name && spotOf(name) ? name : undefined;
  };

  const selectedName = () => {
    const within = selecting.within();

    if (!within) {
      return undefined;
    }

    const { side, from, to } = within;

    const root = Array.from(node.querySelectorAll('diffs-container')).find(
      (host) => pageOf(host) === from.page,
    )?.shadowRoot;

    const row = root && linesOf(root, side)[from.line];
    const isClick = from.offset === to;
    // A click lands between two characters, and either can be of the name.
    const reach = Number(isClick);
    const name = row && nameIn(row.textContent, from.offset - reach, to + reach);

    return row && name ? { row, start: name[0], end: name[1] } : undefined;
  };

  /** Tells selected lines from others, when they are in a file with rules. */
  const linesKey = () => {
    const parts = selecting.within() ? [] : selecting.selected();
    const ruled = blocks().filter(({ index }) => isRuled(index));
    const pages = new Set(ruled.map(({ page }) => page));

    const coded = parts.flatMap((part) =>
      part.kind === 'code' && part.pages.some((page) => pages.has(page)) ? [part] : [],
    );

    const keys = coded.map(({ side, first, last }) =>
      [side, first.page, first.line, last.page, last.line].join(' '),
    );

    return keys.length > 0 ? keys.join(',') : undefined;
  };

  const askLines = async () => {
    const isHere = selecting.hold();
    const places = await aboutPlaces();
    const [about, ...others] = places.filter(({ index }) => isRuled(index));

    if (!about || !isHere() || signal.aborted) {
      return;
    }

    // No function is around lines of two files.
    if (others.length > 0) {
      report(undefined, true);

      return;
    }

    const { index, covered } = about;
    const isNew = covered.lines.new.length > 0;
    const ranges = isNew ? covered.lines.new : covered.lines.old;
    const side = isNew ? 'right' : 'left';
    const line = ranges[0]?.[0];
    const last = ranges.at(-1)?.[1];

    if (line !== undefined && last !== undefined) {
      report({ index, side, line, character: 0, last }, false);
    }
  };

  const unlink = () => {
    CSS.highlights.delete(highlightName);
    linked?.removeAttribute('data-linked');
    linked = undefined;
  };

  const link = (event: MouseEvent) => {
    unlink();

    const name = pointedName(event);
    const from = name && boundary(name.row, name.start);
    const to = name && boundary(name.row, name.end);

    if (!from || !to) {
      return;
    }

    const range = document.createRange();

    range.setStart(from.text, from.remaining);
    range.setEnd(to.text, to.remaining);
    CSS.highlights.set(highlightName, new Highlight(range));
    linked = name.row;
    linked.setAttribute('data-linked', '');
  };

  const follow = (isHeld: boolean) => {
    if (isHeld && pointer) {
      link(pointer);
    } else if (linked) {
      unlink();
    }
  };

  const forget = () => {
    pointer = undefined;
    unlink();
  };

  node.addEventListener(
    'pointermove',
    (event) => {
      pointer = event;
      follow(hasKey(event) && event.buttons === 0);
    },
    { signal, passive: true },
  );

  node.addEventListener('pointerleave', forget, { signal });
  node.addEventListener('scroll', unlink, { signal, passive: true });
  globalThis.addEventListener('blur', forget, { signal });
  signal.addEventListener('abort', forget);

  for (const type of ['keydown', 'keyup'] as const) {
    globalThis.addEventListener(
      type,
      (event) => {
        if (event.key === (onMac ? 'Meta' : 'Control')) {
          follow(type === 'keydown');
        }
      },
      { signal },
    );
  }

  /** Selects the name that a menu opens on, so that the reader sees what the menu is about. */
  const selectUnder = (event: MouseEvent) => {
    const name = pointedName(event);

    if (!isOnSelection(event)) {
      if (name) {
        selecting.selectIn(name.row, name.start, name.end);
      }

      return;
    }

    // In a longer selection, the menu is about the name under the pointer.
    const spot = spotOf(name ?? selectedName());
    const menu = selectionOf(Number(node.dataset.menuIndex));

    noted = spot ?? (linesKey() === undefined ? undefined : 'lines');
    node.dataset.menuIndex = String(selectionIndex({ ...menu, named: noted !== undefined }));
  };

  const selectForMenu = (event: MouseEvent) => {
    const wasSelected = isOnSelection(event);

    selectUnder(event);

    if (wasSelected || !isOnSelection(event)) {
      return;
    }

    // The diff needs a moment to know what can be done with what is selected now.
    event.preventDefault();
    event.stopPropagation();

    const [target] = event.composedPath();

    setTimeout(() => {
      target?.dispatchEvent(new MouseEvent('contextmenu', event));
    });
  };

  node.addEventListener(
    'pointerdown',
    (event) => {
      const isMacMenu = onMac && event.ctrlKey;

      down = { x: event.clientX, y: event.clientY };

      // The menu itself opens later, once the diff knows what can be done with the name.
      if (event.button === 2 || isMacMenu) {
        selectUnder(event);
      }
    },
    { signal },
  );

  // Without a press, when the click closed another menu.
  node.addEventListener('contextmenu', selectForMenu, { signal });

  node.addEventListener(
    'click',
    (event) => {
      const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
      const isPlain = hasKey(event) && !event.shiftKey && moved <= stillWithin;
      const spot = isPlain ? spotOf(nameAt(event)) : undefined;

      if (spot) {
        unlink();
        noted = spot;
        report(spot, false);
      }
    },
    { signal },
  );

  const matchedName = () => {
    const ranges = Array.from(mounted.values(), ({ element }) => matches.rangeIn(element));
    const range = ranges.find((one) => one !== undefined);

    return range && nameOf(range);
  };

  const letGo = () => {
    noted = undefined;
    notedFrom = undefined;
    hasGoneOn = false;
  };

  const mark = (next: NamePlace | undefined) => {
    placed.set(next);
    mounted.forEach(placed.show);

    if (next && isRuled(next.index)) {
      const { index, side, line, start } = next;

      noted = { index, side, line, character: start };
    }
  };

  signal.addEventListener('abort', () => {
    placed.set(undefined);
  });

  return {
    marks: {
      show: (item) => {
        matches.show(item);
        placed.show(item);
      },
      drop: (element) => {
        matches.drop(element);
        placed.drop(element);
      },
    },
    mark,
    note: () => {
      const within = selecting.within();
      const lines = linesKey();
      const from = within ? keyOf(within) : lines;
      const spot = lines === undefined ? spotOf(selectedName()) : 'lines';

      // Going to a place drops the selection, and the diff also asks again about the same one.
      if (from !== undefined && from !== notedFrom) {
        noted = spot;
        hasGoneOn = spot === undefined;
      }

      notedFrom = from;

      return spot !== undefined;
    },
    follow: (search) => {
      if (search) {
        letGo();
      }
    },
    forget: () => {
      letGo();
      hasGoneOn = true;
    },
    ask: () => {
      if (noted !== 'lines') {
        report(noted ?? spotOf(matchedName()), hasGoneOn);
      } else if (linesKey() === undefined) {
        // The reader let go of the lines.
        report(undefined, true);
      } else {
        askLines().catch((error: unknown) => {
          reportError(error);
          report(undefined, true);
        });
      }
    },
  };
};
