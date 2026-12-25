import { FileTree as Tree, preparePresortedFileTreeInput } from '@pierre/trees';
import type { FileTreeRowDecoration, FileTreeVisibleRow } from '@pierre/trees';
import { Effect, Fiber, Queue, Schema, Stream } from 'effect';
import { Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';

import { icons } from '../icons/icons.ts';
import { menuFor, menuForFolder, menuForHeading } from '../overlays/contextMenu.ts';
import { tip } from '../overlays/Tooltip.ts';
import { sinceWords } from '../sinceWords.ts';
import { rowHeights } from '../style/rowHeights.ts';
import { dragging } from './dragging.ts';
import { countFiles, folderPath, foldersIn, shortNames, treePaths } from './paths.ts';
import { rowButton } from './rowButton.ts';
import { changedLines, describeFolder, describeRow, letterFor } from './rowWords.ts';
import type { Whitespace } from './rowWords.ts';

import shadowStyles from './treeShadow.css?inline';

type Modifiers = Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'shiftKey'>;

interface View extends Whitespace {
  readonly moves: number;
  readonly open: boolean;
  readonly grouped: boolean;
  readonly filtering: boolean;
  readonly sections: readonly Section[];
  readonly outside: number | undefined;
  readonly viewed: readonly number[];
  readonly changed: readonly number[];
  readonly queue: readonly { readonly index: number; readonly off: boolean }[];
  readonly cleared: readonly { readonly index: number; readonly changed: boolean }[];
  readonly actions: readonly Action[];
  readonly parts: readonly { readonly index: number; readonly left: number }[];
  readonly updated: readonly number[];
  readonly selection: readonly number[];
}

const iconSizes = { toDone: 14, putBack: 14, check: 12, changed: 12, off: 12, unread: 12 };

/** What the buttons on the heading of a section and on its files do. */
export const Action = Schema.Struct({
  section: Schema.String,
  heading: Schema.optionalKey(
    Schema.Struct({
      icon: Schema.Literals(['toDone', 'putBack']),
      name: Schema.String,
      detail: Schema.String,
    }),
  ),
  row: Schema.Struct({
    /** A path from the icons. */
    icon: Schema.String,
    name: Schema.String,
    keys: Schema.optionalKey(Schema.Array(Schema.String)),
  }),
  drop: Schema.Struct({
    /** Says where a dragged file goes. */
    label: Schema.String,
    icon: Schema.String,
    /** Whether the reader sorts the list by hand. */
    sorted: Schema.Boolean,
  }),
});

type Action = typeof Action.Type;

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
  /** How many times the review went to a file, and not only scrolled there. */
  moves: Schema.Int,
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
  actions: Schema.Array(Action),
  /** Which files are viewed in part, and how many changed lines are left. */
  parts: Schema.Array(Schema.Struct({ index: Schema.Int, left: Schema.Int })),
  hideWhitespace: Schema.Boolean,
  /** Files that show their whitespace changes anyway. */
  exposed: Schema.Array(Schema.Int),
  /** Which files to set apart, because the reader has not seen how they are now. */
  updated: Schema.Array(Schema.Int),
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
  /** The button on the heading of a section. */
  PickedHeading: { section: Schema.String },
  /** The button on a file. */
  PickedRow: { index: Schema.Int, section: Schema.String },
  /** Files were put in a section, before another one or last. */
  Dropped: {
    files: Schema.Array(Schema.Int),
    section: Schema.String,
    before: Schema.optionalKey(Schema.Int),
  },
  /** The keyboard went to a folder, or on from it. A heading has no files. */
  FocusedFolder: { files: Schema.optionalKey(Schema.Array(Schema.Int)) },
  PressedEscape: {},
});

const treeDrawings = { ...icons, putBack: icons.undo };

const treeIcon = (name: keyof typeof iconSizes) =>
  `<symbol id="lagotto-${name}" viewBox="0 0 24 24"><path d="${treeDrawings[name]}" fill="none" ` +
  'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></symbol>';

const treeIcons = {
  set: 'minimal' as const,
  spriteSheet:
    '<svg width="0" height="0">' +
    (['toDone', 'putBack', 'check', 'changed', 'off', 'unread'] as const).map(treeIcon).join('') +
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
  icon: 'check' | 'changed' | 'off' | 'unread' | undefined,
): FileTreeRowDecoration => {
  const leading = icon && leadingIcon(icon);
  const letter = letterFor(status);
  const rest = { text: text.slice(letter.length).trimStart(), color: 'var(--color-text-quiet)' };

  // Beside an icon the letter takes its room even without one, so that the icons line up.
  return letter === '' && icon === undefined
    ? { text }
    : { text, ...leading, parts: [{ text: letter, color: 'inherit' }, rest] };
};

const selectionKeys = new Set(['a', ' ', 'arrowup', 'arrowdown']);

const isAdding = (event: Modifiers) => event.ctrlKey || event.metaKey;

const extendsSelection = (event: Modifiers) => event.shiftKey || isAdding(event);

/** By how many places a key moves a file in a sorted list. */
const readSortKey = (event: KeyboardEvent) => {
  const steps: Readonly<Record<string, number>> = { ArrowUp: -1, ArrowDown: 1 };

  return event.altKey && !extendsSelection(event) ? steps[event.key] : undefined;
};

const isMovingKey = (event: KeyboardEvent) =>
  !extendsSelection(event) && ['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key);

/** These two go between a folder and what is in it. */
const isReachingKey = (event: KeyboardEvent) =>
  isMovingKey(event) || ['ArrowLeft', 'ArrowRight'].includes(event.key);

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

const describeIcon = (icon: SVGElement, said: Action['heading']) => {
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

/** Writing the same text again would call the observer again. */
const saysSame = ({ dataset }: SVGElement, said: Action['heading']) =>
  dataset['tip'] === said?.name && dataset['tipDetail'] === said?.detail;

// The tree passes on no ARIA attributes for a row, so say what changed once it has drawn the row.
const describe = (root: ShadowRoot, actions: readonly Action[]) => {
  const headings = new Map(actions.map(({ section, heading }) => [section, heading]));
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

    const said = headings.get(row.dataset['button'] ?? '');

    describeDecoration(row, said !== undefined);

    if (icon && !saysSame(icon, said)) {
      describeIcon(icon, said);
    }
  }
};

/** The section whose heading has the button that an event is about. */
const pressedHeading = (event: Event) => {
  const path = event.composedPath();
  const icon = path.find((target) => target instanceof SVGSVGElement);
  const isButton = icon?.closest('[data-item-section="decoration"]') != null;

  return isButton ? icon.closest<HTMLElement>('[data-button]')?.dataset['button'] : undefined;
};

const depthOf = (folder: string) => folder.split('/').length - 1;

/** Folders can start or stop sharing a row, so a row is closed when any folder in it is. */
const isClosed = (row: string, closed: ReadonlySet<string>) =>
  foldersIn(row).some((folder) => closed.has(folder));

/** The folders that a tree can close. The headings stay, so the first folders of each show. */
const foldable = (folders: Iterable<string>, headings: number) =>
  Array.from(folders).filter((folder) => depthOf(folder) > headings);

const sectionAt = (path: string) => path.slice(0, path.indexOf('/'));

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

/** A click focuses a row too, but that is not where the keyboard is. */
const isPointing = () => 'pointing' in document.documentElement.dataset;

const draw = (
  node: HTMLElement,
  given: Files,
  view: View,
  report: {
    open: (index: number) => void;
    toggled: (files: readonly number[]) => void;
    extended: (files: readonly number[], adding: boolean, from?: readonly number[]) => void;
    folders: (folders: Folds) => void;
    left: () => void;
    escaped: () => void;
    heading: (section: string) => void;
    row: (index: number, section: string) => void;
    folder: (files?: readonly number[]) => void;
    dropped: (files: readonly number[], section: string, before?: number) => void;
  },
) => {
  // Named among all files, so that a name stays the same in every list.
  const nameAll = (files: Files) => ({ files, names: shortNames(files.map(({ path }) => path)) });

  let named = nameAll(given);
  let shown = view;
  let rows = list(named, view);
  let current: string | undefined;
  let marking = false;
  /** Whether the keyboard was on the current file before the rows changed. */
  let isHeld = false;
  let clearing = false;
  let viewed = new Set(view.viewed);
  let left = new Map(view.parts.map((part) => [part.index, part.left]));
  let changed = new Set(view.changed);
  let postponed = postponedIn(view);
  let cleared = new Map(view.cleared.map((file) => [file.index, file.changed]));
  let updated = new Set(view.updated);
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

  const fileAt = (path: string) => named.files[rows.indices.get(path) ?? -1];

  const indexOf = (path: string | undefined) => rows.indices.get(path ?? '');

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

  const canClear = (index: number) =>
    !viewed.has(index) && cleared.get(index) !== false && !left.has(index);

  const iconFor = (row: FileTreeVisibleRow) => {
    if (isViewed(row)) {
      return 'check';
    }

    if (isUnread(row)) {
      return 'unread';
    }

    const { isOff, since } = reasonFor(row);

    if (isOff) {
      return 'off';
    }

    return since !== undefined ? 'changed' : undefined;
  };

  /** A closed folder says it for the files in it. */
  const isUpdated = (row: FileTreeVisibleRow) =>
    row.kind === 'directory'
      ? !row.isExpanded &&
        Array.from(updated).some((index) => rows.pathOf.get(index)?.startsWith(row.path) === true)
      : updated.has(rows.indices.get(row.path) ?? -1);

  /** How far the reader is with a file, for its looks. */
  const progressOf = (row: FileTreeVisibleRow) => ({
    'data-viewed': isViewed(row) || isUnread(row) ? '' : undefined,
    'data-updated': isUpdated(row) ? '' : undefined,
  });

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

    const news = isUpdated(row) ? ' · Updated' : '';

    return { text, words: words + why + news };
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

  const actionOf = (path: string) =>
    shown.actions.find(({ section }) => path.startsWith(section + '/'));

  const buttonOn = (row: FileTreeVisibleRow) =>
    row.depth === 0 ? actionOf(row.path)?.heading : undefined;

  const decorateFolder = (row: FileTreeVisibleRow) => {
    if (isHeading(row)) {
      const { note } = sectionOf(row) ?? {};
      const text = note ?? String(rows.counts.get(row.path) ?? 0);
      const parts = note === undefined ? {} : { parts: [{ text, color: 'inherit' }] };
      const button = buttonOn(row);

      return { text, ...parts, ...(button ? leadingIcon(button.icon) : {}) };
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

      return { ...tip(row.name, said), ...menuForHeading(row.path) };
    }

    if (row.kind === 'directory') {
      const news = isUpdated(row) ? ' · Updated' : '';
      const said = row.isExpanded ? {} : tip(row.name, folderFor(row).words + news);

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
      'data-button': buttonOn(row) && row.path.slice(0, -1),
      'data-noted': sectionOf(row)?.note === undefined ? undefined : '',
      ...progressOf(row),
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

  /** Says which files the folder has in a newer version of the review. */
  const renumberFolder = () => {
    if (ownFolder !== undefined && rows.counts.has(ownFolder)) {
      goToFolder(ownFolder);
    }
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

  const scroller = () => shadow?.querySelector<HTMLElement>('[data-file-tree-virtualized-scroll]');

  /**
   * Where the list is scrolled to, and whether the current file is in sight there. That file can have
   * another number in a newer version of the review.
   */
  const viewNow = (isNewer: boolean) => {
    const around = scroller();
    const { top, bottom } = (around ?? node).getBoundingClientRect();
    const path = current === undefined ? undefined : (closedFolderAround(current) ?? current);
    const drawn = Array.from(shadow?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? []);
    const row = drawn.find(({ dataset }) => dataset['itemPath'] === path);
    const place = row?.getBoundingClientRect();
    const isSeen = place !== undefined && place.bottom > top && place.top < bottom;

    const index = isNewer ? undefined : indexOf(current);

    return { index, top: around?.scrollTop ?? 0, isSeen };
  };

  let kept: ReturnType<typeof viewNow> | undefined;
  /** Whether the reader dragged files to where they are now, and looks at that part of the list. */
  let isDropped = false;
  let restoring = 0;

  /** Goes back to another part of the list, when the reader looked at that. */
  const restoreView = (index: number) => {
    const { top, isSeen } = kept ?? {};
    const isLeft = isDropped || isSeen === false;
    const isSame = (kept?.index ?? index) === index;

    if (top === undefined || !isLeft || !isSame) {
      return;
    }

    scroller()?.scrollTo(0, top);

    // The tree scrolls as it draws, so go back after that and before anything shows.
    restoring = requestAnimationFrame(() => {
      scroller()?.scrollTo(0, top);
    });
  };

  /** Whether files only go to other lists, and the tree shows the same ones. */
  const keepsView = (next: View) =>
    next.queue !== shown.queue || next.cleared !== shown.cleared || next.viewed !== shown.viewed;

  /** Whether the folders that the reader closed in a filter stay closed. */
  const keepsFolders = (next: View, isNewer: boolean) => {
    const isAlike = isNewer || hasOnlyMoved(shown, next);

    return next.filtering && shown.filtering && isAlike;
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
      const action = rows.indices.has(path) ? actionOf(path)?.row : undefined;

      return action && { path, name: action.name, icon: action.icon, keys: action.keys ?? [] };
    },
    (path) => {
      const index = rows.indices.get(path);
      const section = actionOf(path)?.section;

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
      return others.filter(canClear).length;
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

  let height = node.clientHeight;

  // What appears below the list can cover the file that the reader just picked at its end.
  const resized = new ResizeObserver(() => {
    const { bottom } = node.getBoundingClientRect();

    const row = shadow?.querySelector('[data-item-selected="true"]');
    const end = row?.getBoundingClientRect().bottom ?? 0;
    const isCovered = end > bottom && end <= bottom + height - node.clientHeight;

    height = node.clientHeight;

    if (isCovered) {
      showCurrent();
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
    /** Draws the rows again, which the tree does not do for something only we know. */
    view(next: View): void {
      shown = next;
      viewed = new Set(next.viewed);
      left = new Map(next.parts.map((part) => [part.index, part.left]));
      changed = new Set(next.changed);
      postponed = postponedIn(next);
      cleared = new Map(next.cleared.map((file) => [file.index, file.changed]));
      updated = new Set(next.updated);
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
    /** Shows other rows, of a newer version of the review when the files are others too. */
    arrange(next: View, files: Files): void {
      const isNewer = files !== named.files;
      const isMoving = keepsFolders(next, isNewer);
      const folder = focusedFolder();

      isHeld ||= holdsFocus();
      kept = keepsView(next) ? viewNow(isNewer) : undefined;
      isDropped = drags?.isLanding() === true;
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
    /** Shows the current file. The keyboard goes along when the reader went there with a hotkey. */
    select(index: number, isGoing: boolean): void {
      const isAlong = isGoing && !isReaching && node.matches(':focus-within');
      const isFollowing = isHeld || isAlong || holdsFocus();

      isHeld = false;
      current = rows.pathOf.get(index);
      mark();
      showCurrent(isFollowing);

      cancelAnimationFrame(restoring);
      restoreView(index);
      kept = undefined;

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
      cancelAnimationFrame(restoring);
      over.close();
      drags?.close();
      resized.disconnect();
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

/** Whether a button on a heading comes, goes or says something else. */
const describesOther = (next: View, view: View) =>
  next.actions.some(({ heading }, place) => {
    const before = view.actions[place]?.heading;

    return heading?.name !== before?.name || heading?.detail !== before?.detail;
  });

/** Whether some rows say something else about their files. */
const looksDifferent = (next: View, view: View) => {
  const isRecounted = next.hideWhitespace !== view.hideWhitespace || next.exposed !== view.exposed;
  const isMoved = next.queue !== view.queue || next.changed !== view.changed;
  const isCleared = next.cleared !== view.cleared || describesOther(next, view);
  const isViewedSame = next.viewed === view.viewed && sameParts(next.parts, view.parts);
  const isMarked = !isViewedSame || next.selection !== view.selection;

  const isUpdated = next.updated !== view.updated;

  return [isRecounted, isMoved, isCleared, isMarked, isUpdated].includes(true);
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
          heading: (section: string) => {
            Queue.offerUnsafe(queue, Messages.PickedHeading({ section }));
          },
          row: (index: number, section: string) => {
            Queue.offerUnsafe(queue, Messages.PickedRow({ index, section }));
          },
          dropped: (dropped: readonly number[], section: string, before?: number) => {
            const place = before === undefined ? {} : { before };

            Queue.offerUnsafe(queue, Messages.Dropped({ files: dropped, section, ...place }));
          },
          folder: (inside?: readonly number[]) => {
            const about = inside === undefined ? {} : { files: inside };

            Queue.offerUnsafe(queue, Messages.FocusedFolder(about));
          },
          escaped: () => {
            Queue.offerUnsafe(queue, Messages.PressedEscape());
          },
        };

        let view: View = initial;
        let drawn = files;
        let folded = firstFold.sequence;
        let active: number | undefined;
        /** Whether the review went to the file that is shown next. */
        let isGoing = false;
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

        const show = (index: number) => {
          tree.select(index, isGoing);
          isGoing = false;
        };

        const selectLater = (index: number) =>
          Effect.sleep(selectDelay).pipe(
            Effect.andThen(
              Effect.sync(() => {
                pendingSelect = undefined;
                show(index);
              }),
            ),
          );

        const follow = Effect.fnUntraced(function* ({
          selected,
          fold,
          files: nextFiles,
          ...next
        }: typeof Props.Type) {
          const arranged = nextFiles !== drawn || next.sections !== view.sections;
          const redrawn = looksDifferent(next, view);
          const opened = next.open && !view.open;
          const initialMount = active === undefined;

          isGoing ||= next.moves !== view.moves;

          view = next;

          drawn = nextFiles;

          if (arranged) {
            tree.arrange(view, nextFiles);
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
            show(selected);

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
    PickedHeading: (context, message) => context.emit(message),
    PickedRow: (context, message) => context.emit(message),
    FocusedFolder: (context, message) => context.emit(message),
    Dropped: (context, message) => context.emit(message),
    PressedEscape: (context, message) => context.emit(message),
  },
  view: (h) =>
    h.nav.class('fileTree').attr('aria-label', 'Changed files').onMount(RenderTree(h.props)),
});
