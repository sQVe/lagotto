import { FileTree as Tree, preparePresortedFileTreeInput } from '@pierre/trees';
import type { FileTreeRowDecoration, FileTreeVisibleRow } from '@pierre/trees';
import { Effect, Fiber, Queue, Schema, Stream } from 'effect';
import { Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';

import { icons } from '../icons/icons.ts';
import { menuFor, menuForFolder } from '../overlays/contextMenu.ts';
import { tip } from '../overlays/Tooltip.ts';
import { plural } from '../plural.ts';
import { sinceWords } from '../sinceWords.ts';
import { rowHeights } from '../style/rowHeights.ts';
import { countFiles, folderPath, foldersIn, shortNames, treePaths } from './paths.ts';

import shadowStyles from './treeShadow.css?inline';

type Modifiers = Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'shiftKey'>;

interface Whitespace {
  readonly hideWhitespace: boolean;
  readonly exposed: readonly number[];
}

interface View extends Whitespace {
  readonly open: boolean;
  readonly grouped: boolean;
  readonly filtering: boolean;
  readonly sections: readonly Section[];
  readonly outside: number | undefined;
  readonly viewed: readonly number[];
  readonly changed: readonly number[];
  readonly queue: readonly { readonly index: number; readonly off: boolean }[];
  readonly cleared: readonly { readonly index: number; readonly changed: boolean }[];
  readonly clears: { readonly name: string; readonly detail: string } | undefined;
  readonly parts: readonly { readonly index: number; readonly left: number }[];
  readonly selection: readonly number[];
}

/** Files under a heading of their own, in order. The tree leaves out one without any. */
export const Section = Schema.Struct({
  name: Schema.String,
  files: Schema.Array(Schema.Int),
  /** Lists the files by name, without their folders. */
  flat: Schema.Boolean,
  /** Whether it is closed until the reader opens it. */
  folded: Schema.Boolean,
  /** What the heading says instead of the number of files. */
  note: Schema.optionalKey(Schema.String),
});

type Section = typeof Section.Type;

const lineCounts = { additions: Schema.Int, deletions: Schema.Int };

const TreeFile = Schema.Struct({
  ...lineCounts,
  /** The counts without whitespace changes, when that hides something. */
  quiet: Schema.optionalKey(Schema.Struct(lineCounts)),
  path: Schema.String,
  group: Schema.String,
  status: Schema.String,
  kind: Schema.String,
  label: Schema.String,
});

const props = {
  files: Schema.Array(TreeFile),
  /** Whether the tree shows. It goes to the current file each time it opens. */
  open: Schema.Boolean,
  grouped: Schema.Boolean,
  /** Whether the reader asks for some files. Every folder then opens to show its matches. */
  filtering: Schema.Boolean,
  sections: Schema.Array(Section),
  /** A listed file that the filter leaves out. */
  outside: Schema.UndefinedOr(Schema.Int),
  viewed: Schema.Array(Schema.Int),
  /** Which files changed after they were viewed. */
  changed: Schema.Array(Schema.Int),
  /** The files to review, and which of them the reader put off. */
  queue: Schema.Array(Schema.Struct({ index: Schema.Int, off: Schema.Boolean })),
  /** The files cleared without reading them, and which of them changed since. */
  cleared: Schema.Array(Schema.Struct({ index: Schema.Int, changed: Schema.Boolean })),
  /** What the button on the heading of the folders says, while there are files to clear. */
  clears: Schema.UndefinedOr(Schema.Struct({ name: Schema.String, detail: Schema.String })),
  /** Which files are viewed in part, and how many changed lines are left. */
  parts: Schema.Array(Schema.Struct({ index: Schema.Int, left: Schema.Int })),
  hideWhitespace: Schema.Boolean,
  /** Files that show their whitespace changes anyway. */
  exposed: Schema.Array(Schema.Int),
  /** The files that the reader selected. Without any, only the current file is marked. */
  selection: Schema.Array(Schema.Int),
  /** The current file. */
  selected: Schema.Int,
  /** What to do with every folder, once each time `sequence` changes. */
  fold: Schema.Struct({ closed: Schema.Boolean, sequence: Schema.Int }),
};

/** Whether some show as open, and some as closed. */
export const Folds = Schema.Struct({ open: Schema.Boolean, closed: Schema.Boolean });

type Folds = typeof Folds.Type;

const Props = Schema.Struct(props);

type Files = typeof props.files.Type;

const Messages = UiSchema.TaggedEnum({
  Selected: { index: Schema.Int },
  /** Add these files to the selection, or take them away. */
  ToggledFiles: { files: Schema.Array(Schema.Int) },
  /** Select up to these files. The keyboard says from where, and a click goes on from the last one. */
  ExtendedSelection: {
    files: Schema.Array(Schema.Int),
    from: Schema.optionalKey(Schema.Array(Schema.Int)),
    adding: Schema.Boolean,
  },
  ChangedFolders: { folders: Folds },
  /** The reader went up from the first row. */
  LeftTop: {},
  PickedClear: {},
  PressedEscape: {},
});

// Most files are modified, so those show nothing. An untracked file is new to the reviewer.
const letters: Readonly<Record<string, string>> = { M: '', '?': 'A' };

/** How many changed lines of a file are on screen. */
export const changedLines = (
  file: Pick<typeof TreeFile.Type, 'additions' | 'deletions' | 'quiet'>,
  index: number,
  { hideWhitespace, exposed }: Whitespace,
): number => {
  const isQuiet = hideWhitespace && !exposed.includes(index);
  const { additions, deletions } = (isQuiet ? file.quiet : undefined) ?? file;

  return additions + deletions;
};

/** What a row says about its file, in short for the eye and in words for a tooltip or a reader. */
export const describeRow = (
  {
    status,
    label,
    lines = 0,
    unread = false,
  }: Pick<typeof TreeFile.Type, 'status' | 'label'> & {
    readonly lines?: number;
    /** Whether it was cleared without reading it. */
    readonly unread?: boolean;
  },
  viewed: boolean,
  left?: number,
  outside = false,
): { text: string; words: string } => {
  const letter = letters[status] ?? status;
  const more = outside ? ' · Not in the filter' : '';

  if (left !== undefined && !viewed) {
    const text = (letter + ' ' + left + ' left').trimStart();

    return { text, words: label + ' · ' + plural(left, 'changed line') + ' not viewed' + more };
  }

  if (viewed) {
    return { text: (letter + ' ✓').trimStart(), words: label + ' · Viewed' + more };
  }

  if (unread) {
    return { text: letter, words: label + ' · Not read' + more };
  }

  const changed = lines > 0 ? ' · ' + plural(lines, 'changed line') : '';

  return { text: letter, words: label + changed + more };
};

const iconSizes = { toDone: 14, changed: 12, off: 12, unread: 12 };

const treeIcon = (name: keyof typeof iconSizes) =>
  `<symbol id="lagotto-${name}" viewBox="0 0 24 24"><path d="${icons[name]}" fill="none" ` +
  'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></symbol>';

const treeIcons = {
  set: 'minimal' as const,
  spriteSheet:
    '<svg width="0" height="0">' +
    [treeIcon('toDone'), treeIcon('changed'), treeIcon('off'), treeIcon('unread')].join('') +
    '</svg>',
};

const leadingIcon = (name: keyof typeof iconSizes) => {
  const size = iconSizes[name];

  return {
    leadingIcon: { name: 'lagotto-' + name, width: size, height: size, viewBox: '0 0 24 24' },
  };
};

/** Draws the letter apart, so that it stands out from what is beside it. */
const decorateFile = (
  text: string,
  status: string,
  icon: 'changed' | 'off' | 'unread' | undefined,
): FileTreeRowDecoration => {
  const leading = icon && leadingIcon(icon);
  const letter = letters[status] ?? status;
  const rest = { text: text.slice(letter.length), color: 'var(--color-text-quiet)' };

  return letter === ''
    ? { text, ...leading }
    : { text, ...leading, parts: [{ text: letter, color: 'inherit' }, rest] };
};

export const describeFolder = (
  files: number,
  holdsCurrent: boolean,
  selected = 0,
): { text: string; words: string } => {
  const text = plural(files, 'file');
  const current = holdsCurrent ? ', including the current file' : '';
  const some = selected > 0 ? ' · ' + selected + ' selected' : '';

  return { text, words: text + current + some };
};

const selectionKeys = new Set(['a', ' ', 'arrowup', 'arrowdown']);

const isAdding = (event: Modifiers) => event.ctrlKey || event.metaKey;

const extendsSelection = (event: Modifiers) => event.shiftKey || isAdding(event);

/** What a key does to the selection, or `nothing` when only the tree would act on it. */
export const readKey = (
  event: Modifiers & Pick<KeyboardEvent, 'key' | 'repeat'>,
): 'toggle' | 'up' | 'down' | 'nothing' | undefined => {
  const key = event.key.toLowerCase();

  if (!extendsSelection(event) || !selectionKeys.has(key)) {
    return undefined;
  }

  if (isAdding(event)) {
    return key === ' ' && !event.repeat ? 'toggle' : 'nothing';
  }

  const arrows: Readonly<Record<string, 'up' | 'down'>> = { arrowup: 'up', arrowdown: 'down' };

  return arrows[key] ?? 'nothing';
};

/** The row at the top of the tree: the first folder, or a file outside any. */
export const topRow = (first: string): string => {
  const end = first.indexOf('/');

  return end === -1 ? first : first.slice(0, end + 1);
};

const placeSection = (
  { files, names }: { readonly files: Files; readonly names: readonly string[] },
  { name, files: listed, flat }: Section,
  grouped: boolean,
) => {
  if (flat) {
    return listed.flatMap((index) => {
      const path = names[index];

      return path === undefined ? [] : { path, group: name };
    });
  }

  const shown = listed.flatMap((index) => files[index] ?? []);

  return shown.map(({ path, group }) => ({ path, group: grouped ? name + '/' + group : name }));
};

/** How many headings are above the folders of a section. */
const headingsAbove = (grouped: boolean) => (grouped ? 2 : 1);

const list = (named: Parameters<typeof placeSection>[0], { grouped, sections }: View) => {
  const listed = sections.flatMap((section) => section.files);
  const placed = sections.flatMap((section) => placeSection(named, section, grouped));
  const paths = treePaths(placed);
  const indices = new Map<string, number>();
  const pathOf = new Map<number, string>();

  for (const [row, path] of paths.entries()) {
    const index = listed[row] ?? -1;

    indices.set(path, index);
    pathOf.set(index, path);
  }

  const input = preparePresortedFileTreeInput(paths);

  return { indices, pathOf, counts: countFiles(paths), input, top: topRow(paths[0] ?? '') };
};

const setAttribute = (element: Element, name: string, value: string) => {
  // Setting it again would call the observer again.
  if (element.getAttribute(name) !== value) {
    element.setAttribute(name, value);
  }
};

const describeIcon = (icon: SVGElement, said: View['clears']) => {
  if (said) {
    icon.dataset['tip'] = said.name;
    icon.dataset['tipDetail'] = said.detail;
    icon.setAttribute('role', 'button');
    icon.setAttribute('tabindex', '0');
    icon.setAttribute('aria-label', said.name);
    icon.setAttribute('aria-description', said.detail);
    icon.setAttribute('aria-hidden', 'false');
  } else {
    delete icon.dataset['tip'];
    delete icon.dataset['tipDetail'];

    icon.setAttribute('aria-hidden', 'true');

    for (const name of ['role', 'tabindex', 'aria-label', 'aria-description']) {
      icon.removeAttribute(name);
    }
  }
};

/**
 * The tree hides a decoration made of parts from screen readers, because the name of the row has its
 * text. That would hide the button too. The tree reuses the element and does not hide it again.
 */
const describeDecoration = (row: HTMLElement, holdsButton: boolean) => {
  const drawn = row.querySelector<HTMLElement>('[data-item-section="decoration"] > span');

  if (holdsButton || drawn?.firstElementChild == null) {
    drawn?.removeAttribute('aria-hidden');
  } else {
    drawn.setAttribute('aria-hidden', 'true');
  }
};

const describeSelected = (row: HTMLElement) => {
  const { selected, itemSelected } = row.dataset;
  const isCurrent = itemSelected === 'true';

  setAttribute(row, 'aria-selected', String(isCurrent || selected !== undefined));
  setAttribute(row, 'aria-current', String(isCurrent));
};

// The tree passes on no ARIA attributes for a row, so say what changed once it has drawn the row.
const describe = (root: ShadowRoot, clears: View['clears']) => {
  const tree = root.querySelector('[role="tree"]');

  if (tree) {
    setAttribute(tree, 'aria-multiselectable', 'true');
  }

  for (const row of root.querySelectorAll<HTMLElement>('[data-item-path]')) {
    const { tipDetail } = row.dataset;

    // Rows that stick to the top have no role.
    if (row.role === 'treeitem') {
      describeSelected(row);
    }

    if (tipDetail === undefined) {
      row.removeAttribute('aria-description');
    } else {
      row.setAttribute('aria-description', tipDetail);
    }

    // The tree reuses its elements, so the icon can have been on another row.
    const icon = row.querySelector<SVGElement>('[data-item-section="decoration"] svg');

    const said = row.dataset['clears'] === undefined ? undefined : clears;

    describeDecoration(row, said !== undefined);

    // Writing the same text again would call the observer again.
    if (icon && icon.dataset['tipDetail'] !== said?.detail) {
      describeIcon(icon, said);
    }
  }
};

const isClearButton = (event: Event) => {
  const path = event.composedPath();
  const icon = path.find((target) => target instanceof SVGSVGElement);

  return icon?.closest('[data-clears] [data-item-section="decoration"]') != null;
};

const depthOf = (folder: string) => folder.split('/').length - 1;

/** Folders can start or stop sharing a row, so a row is closed when any folder in it is. */
const isClosed = (row: string, closed: ReadonlySet<string>) =>
  foldersIn(row).some((folder) => closed.has(folder));

/** The folders that a tree can close. The headings stay, so the first folders of each show. */
const foldable = (folders: Iterable<string>, headings: number) =>
  Array.from(folders).filter((folder) => depthOf(folder) > headings);

const headingOf = ({ name }: Section) => name + '/';

/** A folder inside a closed folder doesn't count as open. */
export const describeFolders = (
  rows: Iterable<string>,
  closed: ReadonlySet<string>,
  headings: number,
): Folds => {
  const listed = Array.from(rows);

  // A folder that shows as open has an open one around it, so the first ones tell.
  const open = listed.some((row) => {
    const above = Array.from(row.matchAll(/\//gu), ({ index }) => row.slice(0, index + 1));
    const isOpen = [row, ...above.slice(0, headings)].every((folder) => !isClosed(folder, closed));

    return depthOf(row) === headings + 1 && isOpen;
  });

  return { open, closed: listed.some((row) => isClosed(row, closed)) };
};

const postponedIn = ({ queue, viewed }: View) => {
  const done = new Set(viewed);
  const postponed = queue.filter(({ index, off }) => off && !done.has(index));

  return new Set(postponed.map(({ index }) => index));
};

/** Whether files only moved from one section to another. */
const hasOnlyMoved = (one: View, other: View) => {
  const before = one.sections.flatMap(({ files }) => files);
  const after = new Set(other.sections.flatMap(({ files }) => files));
  const isAlike = one.sections.every(({ folded }, row) => folded === other.sections[row]?.folded);

  return isAlike && before.length === after.size && before.every((index) => after.has(index));
};

const draw = (
  node: HTMLElement,
  files: Files,
  view: View,
  report: {
    open: (index: number) => void;
    toggled: (files: readonly number[]) => void;
    extended: (files: readonly number[], adding: boolean, from?: readonly number[]) => void;
    folders: (folders: Folds) => void;
    left: () => void;
    escaped: () => void;
    clear: () => void;
  },
) => {
  // Named among all files, so that a name stays the same in every list.
  const named = { files, names: shortNames(files.map(({ path }) => path)) };
  let shown = view;
  let rows = list(named, view);
  let current: string | undefined;
  let marking = false;
  let clearing = false;
  let viewed = new Set(view.viewed);
  let left = new Map(view.parts.map((part) => [part.index, part.left]));
  let changed = new Set(view.changed);
  let postponed = postponedIn(view);
  let cleared = new Map(view.cleared.map((file) => [file.index, file.changed]));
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

  const foldedIn = ({ sections }: Pick<View, 'sections'>) => {
    const folded = sections.filter((section) => section.folded).map(headingOf);

    return new Set(folded);
  };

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

  const fileAt = (path: string) => files[rows.indices.get(path) ?? -1];

  const isViewed = (row: FileTreeVisibleRow) => viewed.has(rows.indices.get(row.path) ?? -1);

  const isUnread = (row: FileTreeVisibleRow) =>
    cleared.get(rows.indices.get(row.path) ?? -1) === false;

  const sinceFor = (index: number) => {
    const wasCleared = cleared.get(index);

    if (wasCleared !== undefined) {
      return wasCleared ? sinceWords.cleared : undefined;
    }

    return changed.has(index) ? sinceWords.viewed : undefined;
  };

  const reasonFor = (row: FileTreeVisibleRow) => {
    const index = rows.indices.get(row.path) ?? -1;

    return { isOff: postponed.has(index), since: sinceFor(index) };
  };

  const iconFor = (row: FileTreeVisibleRow) => {
    if (isUnread(row) && !isViewed(row)) {
      return 'unread';
    }

    const { isOff, since } = reasonFor(row);

    if (isOff) {
      return 'off';
    }

    return since !== undefined ? 'changed' : undefined;
  };

  const isOutside = ({ path }: FileTreeVisibleRow) =>
    shown.outside !== undefined && rows.indices.get(path) === shown.outside;

  const describeFile = (row: FileTreeVisibleRow, file: typeof TreeFile.Type) => {
    const index = rows.indices.get(row.path) ?? -1;
    const lines = changedLines(file, index, shown);

    const { text, words } = describeRow(
      { ...file, lines, unread: isUnread(row) },
      isViewed(row),
      left.get(index),
      isOutside(row),
    );

    const { isOff, since } = reasonFor(row);
    const why = (since === undefined ? '' : ' · ' + since) + (isOff ? ' · You put this off' : '');

    return { text, words: words + why };
  };

  const isHeading = (row: FileTreeVisibleRow) =>
    row.kind === 'directory' && row.depth < headingsAbove(shown.grouped);

  const hidesCurrent = (row: FileTreeVisibleRow) =>
    row.kind === 'directory' && !row.isExpanded && current?.startsWith(row.path) === true;

  const isSelected = (row: FileTreeVisibleRow) =>
    row.kind === 'file'
      ? selection.has(rows.indices.get(row.path) ?? -1)
      : !row.isExpanded && selectedIn.has(row.path);

  const folderFor = (row: FileTreeVisibleRow) =>
    describeFolder(rows.counts.get(row.path) ?? 0, hidesCurrent(row), selectedIn.get(row.path));

  const sectionOf = (row: FileTreeVisibleRow) =>
    row.depth === 0 ? shown.sections.find((section) => headingOf(section) === row.path) : undefined;

  const isClearing = (row: FileTreeVisibleRow) =>
    shown.clears !== undefined && sectionOf(row)?.flat === false;

  const decorateFolder = (row: FileTreeVisibleRow) => {
    if (isHeading(row)) {
      const text = sectionOf(row)?.note ?? String(rows.counts.get(row.path) ?? 0);

      return { text, ...(isClearing(row) ? leadingIcon('toDone') : {}) };
    }

    return row.isExpanded ? null : { text: folderFor(row).text };
  };

  const decorate = (row: FileTreeVisibleRow): FileTreeRowDecoration | null => {
    if (row.kind === 'directory') {
      return decorateFolder(row);
    }

    const file = fileAt(row.path);

    return file ? decorateFile(describeFile(row, file).text, file.status, iconFor(row)) : null;
  };

  const about = (row: FileTreeVisibleRow) => {
    if (isHeading(row)) {
      const { words } = folderFor(row);
      const note = sectionOf(row)?.note;

      const said = note === undefined ? words : words + ' · ' + note;

      return tip(row.name, said);
    }

    if (row.kind === 'directory') {
      const said = row.isExpanded ? {} : tip(row.name, folderFor(row).words);

      return { ...said, ...menuForFolder(folderPath(row.path, headingsAbove(shown.grouped))) };
    }

    const file = fileAt(row.path);

    if (!file) {
      return {};
    }

    const menu = menuFor('file', rows.indices.get(row.path));

    return { ...tip(file.path, describeFile(row, file).words), ...menu };
  };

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
    getRowAttributes: (row) => ({
      'data-heading': isHeading(row) ? '' : undefined,
      'data-hides-current': hidesCurrent(row) ? '' : undefined,
      'data-selected': isSelected(row) ? '' : undefined,
      'data-viewed': isViewed(row) || isUnread(row) ? '' : undefined,
      'data-clears': isClearing(row) ? '' : undefined,
      'data-noted': sectionOf(row)?.note === undefined ? undefined : '',
      'data-outside': isOutside(row) ? '' : undefined,
      'data-kind': row.kind === 'file' ? fileAt(row.path)?.kind : undefined,
      ...about(row),
    }),
    renderRowDecoration: ({ row }) => decorate(row),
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

  const showCurrent = () => {
    if (current !== undefined) {
      tree.scrollToPath(closedFolderAround(current) ?? current, {
        focus: !node.matches(':focus-within'),
        offset: 'nearest',
      });
    }
  };

  /** The files that a row stands for: one, or all in a folder. */
  const filesAt = (path: string) => {
    const index = rows.indices.get(path);

    return index === undefined
      ? Array.from(rows.indices).flatMap(([file, inside]) => (file.startsWith(path) ? inside : []))
      : [index];
  };

  const click = (event: MouseEvent) => {
    if (isClearButton(event)) {
      event.stopPropagation();
      report.clear();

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
    const isPressed = isClearButton(event) && [' ', 'Enter'].includes(event.key);

    // The button goes, so a key that is held down would press what gets the focus next.
    const isHeld = event.repeat && clearing;

    clearing = isPressed || isHeld;

    if (clearing) {
      event.preventDefault();
      // With Ctrl, the row would also take Space, to select its files.
      event.stopImmediatePropagation();
    }

    if (isPressed && !event.repeat) {
      report.clear();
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
  tree.render({ containerWrapper: node });
  fold();

  const shadow = node.firstElementChild?.shadowRoot;

  const described = new MutationObserver(() => {
    if (shadow) {
      describe(shadow, shown.clears);
    }
  });

  if (shadow) {
    describe(shadow, shown.clears);

    described.observe(shadow, {
      subtree: true,
      childList: true,
      attributeFilter: [
        'data-tip-detail',
        'data-clears',
        'data-selected',
        'data-item-selected',
        'aria-selected',
      ],
    });
  }

  return {
    /** Draws the rows again, which the tree does not do for something only we know. */
    view(next: View): void {
      shown = next;
      viewed = new Set(next.viewed);
      left = new Map(next.parts.map((part) => [part.index, part.left]));
      changed = new Set(next.changed);
      postponed = postponedIn(next);
      cleared = new Map(next.cleared.map((file) => [file.index, file.changed]));
      selection = new Set(next.selection);

      // The selection can end or move on without the tree.
      if (reached !== undefined && !filesAt(reached).some((index) => selection.has(index))) {
        reached = undefined;
      }

      countSelected();
      tree.setIcons(treeIcons);

      // The number of files to clear can change without anything new to draw.
      if (shadow) {
        describe(shadow, next.clears);
      }
    },
    arrange(next: View): void {
      const isMoving = next.filtering && shown.filtering && hasOnlyMoved(shown, next);

      shown = next;
      closedNow = isMoving ? closedNow : closedIn(next);
      rows = list(named, next);
      current = undefined;
      countSelected();
      tree.resetPaths({ preparedInput: rows.input });
      fold();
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
    select(index: number): void {
      current = rows.pathOf.get(index);
      mark();
      showCurrent();
    },
    close(): void {
      node.removeEventListener('click', click, { capture: true });
      node.removeEventListener('keydown', press, { capture: true });
      node.removeEventListener('keydown', selectByKey, { capture: true });
      node.removeEventListener('keydown', leave, { capture: true });
      described.disconnect();
      tree.cleanUp();
      node.replaceChildren();
    },
  };
};

const selectDelay = '48 millis';

const sameParts = (first: View['parts'], second: View['parts']): boolean => {
  if (first === second) {
    return true;
  }

  if (first.length !== second.length) {
    return false;
  }

  return first.every((part, position) => {
    const other = second[position];

    return other !== undefined && part.index === other.index && part.left === other.left;
  });
};

/** Whether some rows say something else about their files. */
const looksDifferent = (next: View, view: View) => {
  const isRecounted = next.hideWhitespace !== view.hideWhitespace || next.exposed !== view.exposed;
  const isMoved = next.queue !== view.queue || next.changed !== view.changed;
  const isCleared = next.cleared !== view.cleared || next.clears?.detail !== view.clears?.detail;
  const isViewedSame = next.viewed === view.viewed && sameParts(next.parts, view.parts);
  const isMarked = !isViewedSame || next.selection !== view.selection;

  return [isRecounted, isMoved, isCleared, isMarked].includes(true);
};

const RenderTree = Mount.makeStream(
  'RenderTree',
  { args: props },
  (node: HTMLElement, { files, fold: firstFold, ...initial }, changes) =>
    Stream.callback<typeof Messages.Type>(
      Effect.fnUntraced(function* (queue) {
        const report = {
          open: (index: number) => {
            Queue.offerUnsafe(queue, Messages.Selected({ index }));
          },
          toggled: (toggledFiles: readonly number[]) => {
            Queue.offerUnsafe(queue, Messages.ToggledFiles({ files: toggledFiles }));
          },
          extended: (reached: readonly number[], adding: boolean, from?: readonly number[]) => {
            const start = from === undefined ? {} : { from };

            Queue.offerUnsafe(
              queue,
              Messages.ExtendedSelection({ files: reached, adding, ...start }),
            );
          },
          folders: (folders: Folds) => {
            Queue.offerUnsafe(queue, Messages.ChangedFolders({ folders }));
          },
          left: () => {
            Queue.offerUnsafe(queue, Messages.LeftTop());
          },
          clear: () => {
            Queue.offerUnsafe(queue, Messages.PickedClear());
          },
          escaped: () => {
            Queue.offerUnsafe(queue, Messages.PressedEscape());
          },
        };

        let view: View = initial;
        let folded = firstFold.sequence;
        let active: number | undefined;
        let pendingSelect: Fiber.Fiber<void> | undefined;
        const tree = draw(node, files, view, report);

        const close = () => {
          tree.close();
        };

        const cancelPending = Effect.suspend(() => {
          const fiber = pendingSelect;

          pendingSelect = undefined;

          return fiber ? Fiber.interrupt(fiber) : Effect.void;
        });

        const selectLater = (index: number) =>
          Effect.sleep(selectDelay).pipe(
            Effect.andThen(
              Effect.sync(() => {
                pendingSelect = undefined;
                tree.select(index);
              }),
            ),
          );

        const follow = Effect.fnUntraced(function* ({
          selected,
          fold,
          ...next
        }: View & Pick<typeof Props.Type, 'selected' | 'fold'>) {
          const arranged = next.sections !== view.sections;
          const redrawn = looksDifferent(next, view);
          const opened = next.open && !view.open;
          const initialMount = active === undefined;

          view = next;

          if (arranged) {
            tree.arrange(view);
          }

          if (redrawn) {
            tree.view(view);
          }

          if (fold.sequence !== folded) {
            folded = fold.sequence;
            tree.fold(fold.closed);
          }

          if (arranged || opened || initialMount) {
            yield* cancelPending;
            active = selected;
            tree.select(selected);

            return;
          }

          if (selected !== active) {
            yield* cancelPending;
            active = selected;
            pendingSelect = yield* selectLater(selected).pipe(Effect.forkScoped);
          }
        });

        yield* Effect.addFinalizer(() => Effect.sync(close));
        yield* Stream.runForEach(changes, follow).pipe(Effect.forkScoped);
      }),
    ),
);

export const FileTree = Html.component({
  name: 'FileTree',
  props: Props,
  model: Schema.Null,
  message: Messages,
  events: Messages,
}).make({
  init: () => null,
  update: {
    Selected: (context, message) => context.emit(message),
    ToggledFiles: (context, message) => context.emit(message),
    ExtendedSelection: (context, message) => context.emit(message),
    ChangedFolders: (context, message) => context.emit(message),
    LeftTop: (context, message) => context.emit(message),
    PickedClear: (context, message) => context.emit(message),
    PressedEscape: (context, message) => context.emit(message),
  },
  view: (h) =>
    h.nav.class('fileTree').attr('aria-label', 'Changed files').onMount(RenderTree(h.props)),
});
