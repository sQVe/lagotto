import { FileTree as Tree, preparePresortedFileTreeInput } from '@pierre/trees';
import type { FileTreeRowDecoration, FileTreeVisibleRow } from '@pierre/trees';
import { Effect, Fiber, Queue, Schema, Stream } from 'effect';
import { Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';

import { menuFor } from './contextMenu.ts';
import { plural } from './plural.ts';
import { rowHeights } from './rowHeights.ts';
import { tip } from './Tooltip.ts';
import { countFiles, treePaths } from './treePaths.ts';

import shadowStyles from './treeShadow.css?inline';

interface View {
  readonly open: boolean;
  readonly grouped: boolean;
  readonly filtering: boolean;
  readonly listed: readonly number[];
  readonly viewed: readonly number[];
  readonly parts: readonly { readonly index: number; readonly left: number }[];
}

const TreeFile = Schema.Struct({
  path: Schema.String,
  group: Schema.String,
  status: Schema.String,
  kind: Schema.String,
  label: Schema.String,
});

const props = {
  files: Schema.Array(TreeFile),
  /** Whether the tree shows. It goes to the selected file each time it opens. */
  open: Schema.Boolean,
  /** Whether each group gets a heading of its own. */
  grouped: Schema.Boolean,
  /** Whether some files are left out. Every folder then opens to show its matches. */
  filtering: Schema.Boolean,
  /** Which files to list, and in what order. */
  listed: Schema.Array(Schema.Int),
  /** Which files the reviewer has viewed. */
  viewed: Schema.Array(Schema.Int),
  /** Which files are viewed in part, and how many changed lines are left. */
  parts: Schema.Array(Schema.Struct({ index: Schema.Int, left: Schema.Int })),
  selected: Schema.Int,
};

type Files = typeof props.files.Type;

const Messages = UiSchema.TaggedEnum({ Selected: { index: Schema.Int } });

// Most files are modified, so those show nothing. An untracked file is new to the reviewer.
const letters: Readonly<Record<string, string>> = { M: '', '?': 'A' };

/** What a row says about its file, in short for the eye and in words for a tooltip or a reader. */
export const describeRow = (
  { status, label }: Pick<typeof TreeFile.Type, 'status' | 'label'>,
  viewed: boolean,
  left = 0,
): { text: string; words: string } => {
  const letter = letters[status] ?? status;

  if (left > 0 && !viewed) {
    const text = (letter + ' ' + left + ' left').trimStart();

    return { text, words: label + ' · ' + plural(left, 'changed line') + ' not viewed' };
  }

  return viewed
    ? { text: (letter + ' ✓').trimStart(), words: label + ' · Viewed' }
    : { text: letter, words: label };
};

export const describeFolder = (
  files: number,
  holdsCurrent: boolean,
): { text: string; words: string } => {
  const text = plural(files, 'file');

  return { text, words: holdsCurrent ? text + ', including the current file' : text };
};

// The tree can select several rows, but a review shows one file at a time.
const selectionKeys = new Set(['a', ' ', 'arrowup', 'arrowdown']);

const extendsSelection = (event: MouseEvent | KeyboardEvent) =>
  event.shiftKey || event.ctrlKey || event.metaKey;

const blockSelectionKeys = (event: KeyboardEvent) => {
  if (extendsSelection(event) && selectionKeys.has(event.key.toLowerCase())) {
    event.preventDefault();
    event.stopPropagation();
  }
};

const list = (files: Files, { grouped, listed }: View) => {
  const shown = listed.flatMap((index) => files[index] ?? []);
  const placed = grouped ? shown : shown.map(({ path }) => ({ path }));
  const paths = treePaths(placed);
  const indices = new Map<string, number>();
  const pathOf = new Map<number, string>();

  for (const [row, path] of paths.entries()) {
    const index = listed[row] ?? -1;

    indices.set(path, index);
    pathOf.set(index, path);
  }

  const input = preparePresortedFileTreeInput(paths);

  return { indices, pathOf, counts: countFiles(paths), input };
};

// The tree passes on no ARIA attributes for a row, so say what changed once it has drawn the row.
const describe = (root: ShadowRoot) => {
  for (const row of root.querySelectorAll<HTMLElement>('[role="treeitem"]')) {
    const { tipDetail } = row.dataset;

    if (tipDetail === undefined) {
      row.removeAttribute('aria-description');
    } else {
      row.setAttribute('aria-description', tipDetail);
    }
  }
};

const draw = (node: HTMLElement, files: Files, view: View, open: (index: number) => void) => {
  let shown = view;
  let rows = list(files, view);
  let current: string | undefined;
  let marking = false;
  let viewed = new Set(view.viewed);
  let left = new Map(view.parts.map((part) => [part.index, part.left]));

  // A group heading can hold the same folders as the plain tree, so each has its own closed ones.
  const closed = { grouped: new Set<string>(), plain: new Set<string>() };
  const closedNow = () => (shown.grouped ? closed.grouped : closed.plain);

  const fileAt = (path: string) => files[rows.indices.get(path) ?? -1];

  const isViewed = (row: FileTreeVisibleRow) => viewed.has(rows.indices.get(row.path) ?? -1);

  const describeFile = (row: FileTreeVisibleRow, file: typeof TreeFile.Type) =>
    describeRow(file, isViewed(row), left.get(rows.indices.get(row.path) ?? -1));

  const isHeading = (row: FileTreeVisibleRow) =>
    shown.grouped && row.kind === 'directory' && row.depth === 0;

  const hidesCurrent = (row: FileTreeVisibleRow) =>
    row.kind === 'directory' && !row.isExpanded && current?.startsWith(row.path) === true;

  const folderFor = (row: FileTreeVisibleRow) =>
    describeFolder(rows.counts.get(row.path) ?? 0, hidesCurrent(row));

  const decorateFolder = (row: FileTreeVisibleRow) => {
    if (isHeading(row)) {
      return { text: String(rows.counts.get(row.path) ?? 0) };
    }

    return row.isExpanded ? null : { text: folderFor(row).text };
  };

  const decorate = (row: FileTreeVisibleRow): FileTreeRowDecoration | null => {
    if (row.kind === 'directory') {
      return decorateFolder(row);
    }

    const file = fileAt(row.path);

    return file ? { text: describeFile(row, file).text } : null;
  };

  const about = (row: FileTreeVisibleRow) => {
    if (row.kind === 'directory') {
      return row.isExpanded && !isHeading(row) ? {} : tip(row.name, folderFor(row).words);
    }

    const file = fileAt(row.path);

    if (!file) {
      return {};
    }

    const menu = menuFor('file', rows.indices.get(row.path));

    return { ...tip(file.path, describeFile(row, file).words), ...menu };
  };

  // The selected row always is the file on screen, so undo selecting a folder.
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
    icons: 'minimal',
    unsafeCSS: shadowStyles,
    getRowAttributes: (row) => ({
      'data-heading': isHeading(row) ? '' : undefined,
      'data-hides-current': hidesCurrent(row) ? '' : undefined,
      'data-viewed': isViewed(row) ? '' : undefined,
      'data-kind': row.kind === 'file' ? fileAt(row.path)?.kind : undefined,
      ...about(row),
    }),
    renderRowDecoration: ({ row }) => decorate(row),
    onExpandedChange: (path, expanded) => {
      if (shown.filtering) {
        return;
      }

      if (expanded) {
        closedNow().delete(path);
      } else {
        closedNow().add(path);
      }
    },
    onSelectionChange: () => {
      if (!marking) {
        queueMicrotask(mark);
      }
    },
  });

  const isClosed = (path: string) => {
    const item = tree.getItem(path);

    return item !== null && 'isExpanded' in item && !item.isExpanded();
  };

  /** The outermost closed folder around a file, which is the row that stands in for it. */
  const closedFolderAround = (path: string) =>
    Array.from(path.matchAll(/\//gu), ({ index }) => path.slice(0, index + 1)).find(isClosed);

  const closeAgain = () => {
    for (const path of closedNow()) {
      const item = tree.getItem(path);

      if (item !== null && 'collapse' in item) {
        item.collapse();
      }
    }
  };

  const click = (event: MouseEvent) => {
    const row = event
      .composedPath()
      .find((target) => target instanceof HTMLElement && target.dataset.itemPath !== undefined);

    const path = row instanceof HTMLElement ? row.dataset.itemPath : undefined;
    const index = path === undefined ? undefined : rows.indices.get(path);

    if (extendsSelection(event)) {
      event.stopPropagation();
    }

    if (index !== undefined) {
      current = path;
      open(index);
    }
  };

  // Capture, so the new file is known before the tree reports its selection.
  node.addEventListener('click', click, { capture: true });
  node.addEventListener('keydown', blockSelectionKeys, { capture: true });
  tree.render({ containerWrapper: node });

  const shadow = node.firstElementChild?.shadowRoot;

  const described = new MutationObserver(() => {
    if (shadow) {
      describe(shadow);
    }
  });

  if (shadow) {
    describe(shadow);

    described.observe(shadow, {
      subtree: true,
      childList: true,
      attributeFilter: ['data-tip-detail'],
    });
  }

  return {
    /** Draws the rows again, which the tree does not do for something only we know. */
    view(next: Pick<View, 'viewed' | 'parts'>): void {
      viewed = new Set(next.viewed);
      left = new Map(next.parts.map((part) => [part.index, part.left]));
      tree.setIcons('minimal');
    },
    arrange(next: View): void {
      shown = next;
      rows = list(files, next);
      current = undefined;
      tree.resetPaths({ preparedInput: rows.input });

      if (!next.filtering) {
        closeAgain();
      }
    },
    select(index: number): void {
      current = rows.pathOf.get(index);
      mark();

      if (current !== undefined) {
        tree.scrollToPath(closedFolderAround(current) ?? current, {
          focus: !node.matches(':focus-within'),
          offset: 'nearest',
        });
      }
    },
    close(): void {
      node.removeEventListener('click', click, { capture: true });
      node.removeEventListener('keydown', blockSelectionKeys, { capture: true });
      described.disconnect();
      tree.cleanUp();
      node.replaceChildren();
    },
  };
};

const selectDelay = '48 millis';

const RenderTree = Mount.makeStream(
  'RenderTree',
  { args: props },
  (node: HTMLElement, { files, ...initial }, changes) =>
    Stream.callback<number>(
      Effect.fnUntraced(function* (queue) {
        const open = (index: number) => {
          Queue.offerUnsafe(queue, index);
        };

        let view: View = initial;
        let active: number | undefined;
        let pendingSelect: Fiber.Fiber<void> | undefined;
        const tree = draw(node, files, view, open);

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
          ...next
        }: View & { selected: number }) {
          const arranged = next.listed !== view.listed;
          const marked = next.viewed !== view.viewed || next.parts !== view.parts;
          const opened = next.open && !view.open;
          const initialMount = active === undefined;

          view = next;

          if (marked) {
            tree.view(view);
          }

          if (arranged) {
            tree.arrange(view);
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
  props: Schema.Struct(props),
  model: Schema.Null,
  message: Messages,
  events: Messages,
}).make({
  init: () => null,
  update: { Selected: (context, message) => context.emit(message) },
  view: (h) =>
    h.nav
      .class('fileTree')
      .attr('aria-label', 'Changed files')
      .onMount(RenderTree(h.props).pipe(Mount.map((index) => Messages.Selected({ index })))),
});
