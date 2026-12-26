import type { FileTreeVisibleRow } from '@pierre/trees';
import { FileTree as Tree } from '@pierre/trees';

import { rowHeights } from '../style/rowHeights.ts';
import { dragging } from './dragging.ts';
import {
  extendsSelection,
  isAdding,
  isMovingKey,
  isReachingKey,
  readKey,
  readSortKey,
} from './keys.ts';
import { listPlace } from './listPlace.ts';
import type { Files, Folds, Report, View } from './model.ts';
import { countFiles, foldersIn, shortNames } from './paths.ts';
import { rowButton } from './rowButton.ts';
import { marksOf, rowContent } from './rows/content.ts';
import { describe } from './rows/labels.ts';
import {
  depthOf,
  describeFolders,
  foldable,
  hasOnlyMoved,
  headingOf,
  headingsAbove,
  isClosed,
  list,
  sectionAt,
} from './rows/rows.ts';
import { treeIcons } from './rows/words.ts';

import shadowStyles from './treeShadow.css?inline';

interface DrawnTree {
  /** Draws the rows again, which the tree does not do for something only we know. */
  readonly view: (next: View) => void;
  /** Shows other rows, of a newer version of the review when the files are others too. */
  readonly arrange: (next: View, files: Files) => void;
  /** Closes or opens every folder. */
  readonly fold: (isClosing: boolean) => void;
  /** Shows the current file. The keyboard goes along when the reader went there with a hotkey. */
  readonly select: (index: number, isGoing: boolean) => void;
  readonly close: () => void;
}

/** The section whose heading has the button that an event is about. */
const pressedHeading = (event: Event) => {
  const path = event.composedPath();
  const icon = path.find((target) => target instanceof SVGSVGElement);
  const isButton = icon?.closest('[data-item-section="decoration"]') != null;

  return isButton ? icon.closest<HTMLElement>('[data-button]')?.dataset['button'] : undefined;
};

/** A click focuses a row too, but that is not where the keyboard is. */
const isPointing = () => 'pointing' in document.documentElement.dataset;

const foldedIn = ({ sections }: Pick<View, 'sections'>) => {
  const folded = sections.filter((section) => section.folded).map(headingOf);

  return new Set(folded);
};

/** Named among all files, so that a name stays the same in every list. */
const nameAll = (files: Files) => ({ files, names: shortNames(files.map(({ path }) => path)) });

export const drawTree = (
  node: HTMLElement,
  given: Files,
  view: View,
  report: Report,
): DrawnTree => {
  let named = nameAll(given);
  let shown = view;
  let rows = list(named, view);
  let current: string | undefined;
  let marking = false;
  /** Whether the keyboard goes along to the file that is shown next. */
  let isHeld = false;
  let clearing = false;
  let marks = marksOf(view);
  let selection = new Set(view.selection);
  /** How many selected files each folder holds. */
  let selectedIn = new Map<string, number>();
  /** The row that the selection last reached, from which Shift with an arrow goes on. */
  let reached: string | undefined;

  const countSelected = () => {
    const paths = Array.from(selection).flatMap((index) => rows.pathOf.get(index) ?? []);

    selectedIn = countFiles(paths);
  };

  countSelected();

  const flatHeadings = () => {
    const flat = shown.sections.filter((section) => section.flat).map(headingOf);

    return new Set(flat);
  };

  // By the path in the repository, not the row, because a row changes when folders join. A heading
  // can hold the same folders as the plain tree, so each has its own closed ones.
  let closed: { grouped: Set<string>; plain: Set<string> } | undefined;

  // A filter starts with every folder open and leaves the others alone.
  const closedIn = ({ filtering, grouped, sections }: View) => {
    if (filtering) {
      return foldedIn({ sections });
    }

    closed ??= { grouped: foldedIn({ sections }), plain: foldedIn({ sections }) };

    return closed[grouped ? 'grouped' : 'plain'];
  };

  let closedNow = closedIn(view);

  let reported: Folds | undefined;

  const reportFolders = () => {
    const flat = flatHeadings();
    const folders = Array.from(rows.counts.keys()).filter((folder) => !flat.has(folder));
    const next = describeFolders(folders, closedNow, headingsAbove(shown.grouped));

    if (next.open !== reported?.open || next.closed !== reported.closed) {
      reported = next;
      report.folders(next);
    }
  };

  const indexOf = (path: string | undefined) => rows.indices.get(path ?? '');

  const content = rowContent({
    files: () => named.files,
    rows: () => rows,
    shown: () => shown,
    current: () => current,
    marks: () => marks,
    selection: () => selection,
    selectedIn: () => selectedIn,
  });

  // The tree only knows the file on screen as selected, and we mark the others. Selecting many rows
  // in the tree is slow, because it copies all of them each time.
  const mark = () => {
    marking = true;

    for (const path of tree.getSelectedPaths()) {
      if (path !== current) {
        tree.getItem(path)?.deselect();
      }
    }

    if (current !== undefined && tree.getSelectedPaths().length === 0) {
      tree.getItem(current)?.select();
    }

    marking = false;
  };

  const tree = new Tree({
    id: 'files',
    preparedInput: rows.input,
    initialExpansion: 'open',
    flattenEmptyDirectories: false,
    stickyFolders: true,
    itemHeight: rowHeights.fileRow,
    icons: treeIcons,
    unsafeCSS: shadowStyles,
    getRowAttributes: content.attributes,
    renderRowDecoration: ({ row }) => content.decorate(row),
    onExpandedChange: (path, expanded) => {
      for (const folder of foldersIn(path)) {
        if (expanded) {
          closedNow.delete(folder);
        } else {
          closedNow.add(folder);
        }
      }

      reportFolders();
    },
    onSelectionChange: () => {
      if (!marking) {
        queueMicrotask(mark);
      }
    },
  });

  /** The outermost closed folder around a file, which is the row that stands in for it. */
  const closedFolderAround = (path: string) =>
    Array.from(path.matchAll(/\//gu), ({ index }) => path.slice(0, index + 1)).find((folder) =>
      isClosed(folder, closedNow),
    );

  /** Report the folds here because setExpandedPaths skips onExpandedChange. */
  const fold = () => {
    const folders = Array.from(rows.counts.keys());
    const open = folders.filter((path) => !isClosed(path, closedNow));

    tree.setExpandedPaths(open);
    reportFolders();
  };

  /** The files that a row stands for: one, or all in a folder. */
  const filesAt = (path: string) => {
    const index = rows.indices.get(path);

    return index === undefined
      ? Array.from(rows.indices).flatMap(([file, inside]) => (file.startsWith(path) ? inside : []))
      : [index];
  };

  /** The folder that the reader went to, and not one that stands in for the current file. */
  let ownFolder: string | undefined;

  const goToFolder = (path: string | undefined) => {
    if (path !== undefined) {
      const isTop = depthOf(path) <= headingsAbove(shown.grouped);

      const inside = isTop ? [] : filesAt(path);

      report.folder(inside);
    } else if (ownFolder !== undefined) {
      report.folder();
    }

    ownFolder = path;
    // Space belongs to such a folder, and to the diff otherwise.
    node.toggleAttribute('data-on-folder', path !== undefined);
  };

  /** The keyboard stays with the current file, unless the reader went to another row with it. */
  const holdsFocus = () => {
    const focused = shadow?.activeElement;

    if (!(focused instanceof HTMLElement)) {
      return false;
    }

    const path = focused.dataset['itemPath'] ?? '';
    const isStandIn = rows.counts.has(path) && ownFolder === undefined;

    return isPointing() || path === current || isStandIn;
  };

  const focusedFolder = () => {
    const focused = shadow?.activeElement;
    const path = focused instanceof HTMLElement ? focused.dataset['itemPath'] : undefined;

    return path !== undefined && rows.counts.has(path) ? path : undefined;
  };

  const showCurrent = (takesFocus = false) => {
    if (current !== undefined) {
      const path = closedFolderAround(current) ?? current;

      tree.scrollToPath(path, {
        focus: takesFocus || !node.matches(':focus-within'),
        offset: 'nearest',
      });

      if (takesFocus) {
        shadow?.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]')?.focus();
        goToFolder(undefined);
      }
    }
  };

  const currentRow = () =>
    current === undefined ? undefined : (closedFolderAround(current) ?? current);

  const place = listPlace(node, currentRow);

  /** Whether files only go to other lists, and the tree shows the same ones. */
  const keepsView = (next: View) =>
    next.queue !== shown.queue || next.cleared !== shown.cleared || next.viewed !== shown.viewed;

  /** Whether the folders that the reader closed in a filter stay closed. */
  const keepsFolders = (next: View, isNewer: boolean) => {
    const isAlike = isNewer || hasOnlyMoved(shown, next);

    return next.filtering && shown.filtering && isAlike;
  };

  /** Says which files the folder has in a newer version of the review. */
  const renumberFolder = () => {
    if (ownFolder !== undefined && rows.counts.has(ownFolder)) {
      goToFolder(ownFolder);
    }
  };

  const click = (event: MouseEvent) => {
    const heading = pressedHeading(event);

    if (heading !== undefined) {
      event.stopPropagation();

      // The button that takes it back can be right there, and a double click would press both.
      if (event.detail <= 1) {
        report.heading(heading);
      }

      return;
    }

    const row = event
      .composedPath()
      .find((target) => target instanceof HTMLElement && target.dataset.itemPath !== undefined);

    const path = row instanceof HTMLElement ? row.dataset.itemPath : undefined;
    const index = path === undefined ? undefined : rows.indices.get(path);

    if (extendsSelection(event)) {
      event.stopPropagation();
    }

    if (path === undefined) {
      return;
    }

    reached = path;

    if (extendsSelection(event)) {
      // Focusing a folder that sticks to the top would scroll to where it is in the list.
      if (row instanceof HTMLElement && row.dataset.fileTreeStickyRow !== 'true') {
        tree.focusPath(path);
      }

      if (event.shiftKey) {
        report.extended(filesAt(path), isAdding(event));
      } else {
        report.toggled(filesAt(path));
      }
    } else if (index !== undefined) {
      current = path;
      report.open(index);
    }
  };

  const isOpenFolder = (path: string) => rows.counts.has(path) && !isClosed(path, closedNow);

  /** Moves the focus to the next file or closed folder, or leaves it when there is none. */
  const focusNext = (path: string, direction: 'up' | 'down') => {
    let last = path;

    for (;;) {
      if (direction === 'up') {
        tree.focusPreviousItem();
      } else {
        tree.focusNextItem();
      }

      const next = tree.getFocusedPath();

      if (next === null || next === last) {
        tree.focusPath(path);

        return undefined;
      }

      if (!isOpenFolder(next)) {
        return next;
      }

      last = next;
    }
  };

  /** The tree does not know the focus of a folder that sticks to the top. */
  const focusedRow = () => {
    const focused = shadow?.activeElement;
    const row = focused instanceof HTMLElement ? focused.dataset.itemPath : undefined;

    return row ?? tree.getFocusedPath() ?? undefined;
  };

  const extendByKey = (path: string, direction: 'up' | 'down') => {
    if (tree.getFocusedPath() !== path) {
      tree.focusPath(path);
    }

    const next = focusNext(path, direction);

    if (next !== undefined) {
      // An open folder has no place of its own, so the selection starts at the row after it.
      const start = isOpenFolder(path) ? next : path;
      const from = reached === path ? undefined : filesAt(start);

      reached = next;
      report.extended(filesAt(next), false, from);
    }
  };

  const selectByKey = (event: KeyboardEvent) => {
    const act = readKey(event);

    if (act === undefined) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const path = focusedRow();

    if (path === undefined || act === 'nothing') {
      return;
    }

    if (act === 'toggle') {
      reached = path;
      report.toggled(filesAt(path));
    } else {
      extendByKey(path, act);
    }
  };

  // The row around the button would take these keys, and Space also marks a file as viewed.
  const press = (event: KeyboardEvent) => {
    const heading = pressedHeading(event);
    const isPressed = heading !== undefined && [' ', 'Enter'].includes(event.key);

    // The button goes, so a key that is held down would press what gets the focus next.
    const isRepeated = event.repeat && clearing;

    clearing = isPressed || isRepeated;

    if (clearing) {
      event.preventDefault();
      // With Ctrl, the row would also take Space, to select its files.
      event.stopImmediatePropagation();
    }

    if (isPressed && !event.repeat) {
      report.heading(heading);
    }
  };

  /** Whether the last key in the tree was one that goes through it. */
  let isReaching = false;

  /** A hotkey acts on what has the outline, so say when the reader took that to a folder. */
  const reportFolder = (event: Event) => {
    const from = event instanceof FocusEvent ? event.relatedTarget : null;
    // The button on a heading is in the tree too, but it is not a row. It can go once it is pressed.
    const wasElsewhere = from instanceof Element && !from.matches('[role="treeitem"]');
    const cameIn = wasElsewhere && !clearing;
    const path = isPointing() ? undefined : focusedFolder();
    const holdsCurrent = path !== undefined && current?.startsWith(path) === true;
    const isEntered = cameIn && !holdsCurrent;
    const isOwn = isReaching || isEntered || path === ownFolder;
    const own = isOwn ? path : undefined;

    goToFolder(own);
  };

  /** Moves a file up or down in the list that the reader sorts, as dragging does. */
  const sort = (event: KeyboardEvent) => {
    const by = readSortKey(event);

    if (by === undefined) {
      return;
    }

    event.preventDefault();
    event.stopImmediatePropagation();

    const index = rows.indices.get(focusedRow() ?? '') ?? -1;
    const sorted = shown.actions.find(({ drop }) => drop.sorted)?.section ?? '';
    const inside = shown.sections.find(({ name }) => name === sorted)?.files ?? [];
    const next = inside.indexOf(index) + by;

    if (inside.includes(index) && inside[next] !== undefined) {
      const others = inside.filter((other) => other !== index);

      report.dropped([index], sorted, others[next]);
    }
  };

  /** Whether the focus moves because of an arrow, and not because of a click. */
  let isStepping = false;

  const step = (event: KeyboardEvent) => {
    isStepping = isMovingKey(event);
    isReaching = isReachingKey(event);
  };

  /** Goes to the file that an arrow leads to. Among several selected files only the focus moves. */
  const follow = (event: Event) => {
    const path = isStepping ? focusedRow() : undefined;
    const index = path === undefined ? undefined : rows.indices.get(path);

    isStepping = false;
    reportFolder(event);

    if (index !== undefined && path !== current && selection.size <= 1) {
      current = path;
      mark();
      report.open(index);
    }
  };

  const leaveFolder = (event: Event) => {
    const next = event instanceof FocusEvent ? event.relatedTarget : null;
    const isInside = next instanceof Node && shadow?.contains(next) === true;

    // The focus comes back to the same row with the window.
    if (!isInside && document.hasFocus()) {
      goToFolder(undefined);
    }
  };

  const leave = (event: KeyboardEvent) => {
    if (event.defaultPrevented) {
      return;
    }

    const row = shadow?.activeElement;
    const isTop = row instanceof HTMLElement && row.dataset.itemPath === rows.top;

    if (event.key === 'ArrowUp' && isTop) {
      report.left();
    } else if (event.key === 'Escape') {
      report.escaped();
    }
  };

  // Capture, so the new file is known before the tree reports its selection.
  node.addEventListener('click', click, { capture: true });
  node.addEventListener('keydown', press, { capture: true });
  node.addEventListener('keydown', selectByKey, { capture: true });
  node.addEventListener('keydown', leave, { capture: true });
  node.addEventListener('keydown', sort, { capture: true });
  node.addEventListener('keydown', step, { capture: true });
  tree.render({ containerWrapper: node });
  fold();

  const shadow = node.firstElementChild?.shadowRoot;

  shadow?.addEventListener('focusin', follow);
  shadow?.addEventListener('focusout', leaveFolder);

  const over = rowButton(
    node,
    (row) => {
      const { itemPath: path = '' } = row.dataset;
      const action = rows.indices.has(path) ? content.actionOf(path)?.row : undefined;

      return action && { path, name: action.name, icon: action.icon, keys: action.keys ?? [] };
    },
    (path) => {
      const index = rows.indices.get(path);
      const section = content.actionOf(path)?.section;

      if (index !== undefined && section !== undefined) {
        report.row(index, section);
      }
    },
  );

  /** How many files would go there. Nobody clears a file that was begun, not even by hand. */
  const countTaken = (section: string, dropped: readonly number[]) => {
    const isSorted = shown.actions.some(
      (action) => action.section === section && action.drop.sorted,
    );

    const isLast = shown.sections.at(-1)?.name === section;
    const here = new Set(shown.sections.find(({ name }) => name === section)?.files);
    const others = dropped.filter((index) => !here.has(index));

    if (isLast && !isSorted) {
      return others.filter(content.canClear).length;
    }

    return isSorted || others.length > 0 ? dropped.length : 0;
  };

  const drags =
    shadow &&
    dragging({
      node,
      shadow,
      rowHeight: rowHeights.fileRow,
      rows: () =>
        tree.getVisibleRows(0, tree.getVisibleCount() - 1).map(({ path, depth }) => ({
          path,
          section: sectionAt(path),
          isHeading: depth === 0,
        })),
      lists: () => shown.actions.map(({ section, drop }) => ({ section, ...drop })),
      pickUp: (path) => {
        const inside = filesAt(path);
        const isTop = depthOf(path) <= headingsAbove(shown.grouped) && rows.counts.has(path);

        if (isTop || inside.length === 0) {
          return undefined;
        }

        const isPicked = selection.size > 1 && inside.every((index) => selection.has(index));

        // The row in hand is a copy of the first one, so that is where it lands.
        const picked = isPicked ? new Set([...inside, ...selection]) : inside;
        const carried = Array.from(picked);
        const others = isPicked ? carried.flatMap((index) => rows.pathOf.get(index) ?? []) : [];

        const paths = Array.from(new Set([path, ...others]));
        const from = new Set(paths.map(sectionAt));

        return { files: carried, paths, from: from.size === 1 ? sectionAt(path) : undefined };
      },
      countTaken,
      drop: (dropped, section, before) => {
        const index = before === undefined ? undefined : rows.indices.get(before);

        report.dropped(dropped, section, index);
      },
      rowOf: (index) => {
        const path = rows.pathOf.get(index);

        return path === undefined ? undefined : (closedFolderAround(path) ?? path);
      },
    });

  shadow?.addEventListener('scroll', over.refresh, { capture: true, passive: true });

  const { fileRow } = rowHeights;

  const scrolled = () =>
    shadow?.querySelector('[data-file-tree-virtualized-scroll]')?.scrollTop ?? 0;

  /** Whether a row shows in a list of this height, below the folders that stick to the top. */
  const isInSight = ({ index, ancestorPaths }: FileTreeVisibleRow, listHeight: number) => {
    const top = index * fileRow - scrolled();
    // The patch of the tree leaves room for one row below those folders.
    const folders = Math.min(ancestorPaths.length, Math.floor(listHeight / fileRow) - 1);

    // At a fractional display scale, both sizes are rounded and can be short by a part of a pixel.
    return top + 1 >= folders * fileRow && top + fileRow <= listHeight + 1;
  };

  let height = node.clientHeight;

  // What appears below the list can cover the files that the reader just picked at its end, and more
  // folders stick to the top of a higher list. Look at places in the list, because the tree moves a
  // picked row that it stops drawing.
  const resized = new ResizeObserver(() => {
    const before = height;
    const first = Math.floor(scrolled() / fileRow);
    const drawn = tree.getVisibleRows(first, first + Math.ceil(before / fileRow));
    const seen = drawn.filter((row) => isInSight(row, before));
    const picked = seen.findLast(({ isFocused, isSelected }) => isFocused || isSelected);

    height = node.clientHeight;

    if (picked !== undefined && !isInSight(picked, height)) {
      tree.scrollToPath(picked.path, { focus: false, offset: 'nearest' });
    }
  });

  resized.observe(node);

  const described = new MutationObserver(() => {
    if (shadow) {
      describe(shadow, shown.actions);
    }
  });

  if (shadow) {
    describe(shadow, shown.actions);

    described.observe(shadow, {
      subtree: true,
      childList: true,
      attributeFilter: [
        'data-tip-detail',
        'data-button',
        'data-selected',
        'data-item-selected',
        'aria-selected',
      ],
    });
  }

  return {
    view(next: View): void {
      const isEnding = selection.size > 0 && next.selection.length === 0;

      // Among selected files only the focus moved, so it goes back to the current one.
      isHeld ||= isEnding && ownFolder === undefined && node.matches(':focus-within');

      shown = next;
      marks = marksOf(next);
      selection = new Set(next.selection);

      // The selection can end or move on without the tree.
      if (reached !== undefined && !filesAt(reached).some((index) => selection.has(index))) {
        reached = undefined;
      }

      countSelected();
      tree.setIcons(treeIcons);

      // The number of files to clear can change without anything new to draw.
      if (shadow) {
        describe(shadow, next.actions);
      }
    },
    arrange(next: View, files: Files): void {
      const isNewer = files !== named.files;
      const isMoving = keepsFolders(next, isNewer);
      const folder = focusedFolder();

      isHeld ||= holdsFocus();

      if (keepsView(next)) {
        const index = isNewer ? undefined : indexOf(current);

        place.keep(index, drags?.isLanding() === true);
      } else {
        place.forget();
      }

      drags?.settle();

      if (isNewer) {
        named = nameAll(files);
      }

      shown = next;
      closedNow = isMoving ? closedNow : closedIn(next);
      rows = list(named, next);
      current = undefined;

      // The files of a folder moved with it, and the tree would go to the folder around it.
      isHeld ||= folder !== undefined && !rows.counts.has(folder);

      countSelected();
      tree.resetPaths({ preparedInput: rows.input });
      fold();

      if (isNewer) {
        renumberFolder();
      }
    },
    fold(isClosing: boolean): void {
      if (isClosing) {
        for (const path of foldable(rows.counts.keys(), headingsAbove(shown.grouped))) {
          for (const folder of foldersIn(path)) {
            closedNow.add(folder);
          }
        }
      } else {
        const flat = flatHeadings();

        for (const folder of closedNow) {
          if (!flat.has(folder)) {
            closedNow.delete(folder);
          }
        }
      }

      fold();
      showCurrent();
    },
    select(index: number, isGoing: boolean): void {
      const isAlong = isGoing && !isReaching && node.matches(':focus-within');
      const isFollowing = isHeld || isAlong || holdsFocus();

      isHeld = false;
      current = rows.pathOf.get(index);
      mark();
      showCurrent(isFollowing);

      place.restore(index);
      over.refresh();
      drags?.arrive();
    },
    close(): void {
      node.removeEventListener('click', click, { capture: true });
      node.removeEventListener('keydown', press, { capture: true });
      node.removeEventListener('keydown', selectByKey, { capture: true });
      node.removeEventListener('keydown', leave, { capture: true });
      node.removeEventListener('keydown', sort, { capture: true });
      node.removeEventListener('keydown', step, { capture: true });
      place.close();
      over.close();
      drags?.close();
      resized.disconnect();
      described.disconnect();
      tree.cleanUp();
      node.replaceChildren();
    },
  };
};
