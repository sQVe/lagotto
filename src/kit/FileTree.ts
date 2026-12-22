import { FileTree as Tree, preparePresortedFileTreeInput } from '@pierre/trees';
import type { FileTreeRowDecoration, FileTreeVisibleRow } from '@pierre/trees';
import { Effect, Queue, Schema, Stream } from 'effect';
import { Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';

import { rowHeights } from './rowHeights.ts';
import { treePaths } from './treePaths.ts';

import shadowStyles from './treeShadow.css?inline';

const TreeFile = Schema.Struct({
  path: Schema.String,
  group: Schema.String,
  status: Schema.String,
  kind: Schema.String,
  label: Schema.String,
  additions: Schema.Int,
  deletions: Schema.Int,
});

const props = {
  files: Schema.Array(TreeFile),
  shown: Schema.NullOr(Schema.Array(Schema.Int)),
  selected: Schema.Int,
};

type Files = typeof props.files.Type;
type Shown = typeof props.shown.Type;

const Messages = UiSchema.TaggedEnum({ Selected: { index: Schema.Int } });

const plural = (count: number, noun: string) => count + ' ' + noun + (count === 1 ? '' : 's');

/** What a row says about its file, in short for the eye and in words for a tooltip or a reader. */
export const describeRow = (
  file: typeof TreeFile.Type,
): { counts: string; status: string; title: string } => {
  const { additions, deletions, label, status } = file;
  const added = additions > 0 ? ['+' + additions] : [];
  const removed = deletions > 0 ? ['−' + deletions] : [];
  const words = [label];

  if (additions > 0) {
    words.push(plural(additions, 'line') + ' added');
  }

  if (deletions > 0) {
    words.push(plural(deletions, 'line') + ' removed');
  }

  return { counts: [...added, ...removed].join(' '), status, title: words.join(', ') };
};

const isHeading = (row: FileTreeVisibleRow) => row.kind === 'directory' && row.depth === 0;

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

const list = (files: Files, shown: Shown) => {
  const positions = shown ?? Array.from(files.keys());
  const listed = positions.flatMap((index) => files[index] ?? []);
  const paths = treePaths(listed);
  const indices = new Map<string, number>();
  const pathOf = new Map<number, string>();
  const totals = new Map<string, number>();

  for (const [row, path] of paths.entries()) {
    const index = positions[row] ?? -1;

    indices.set(path, index);
    pathOf.set(index, path);
  }

  for (const { group } of listed) {
    totals.set(group, (totals.get(group) ?? 0) + 1);
  }

  return { indices, pathOf, totals, input: preparePresortedFileTreeInput(paths) };
};

const draw = (node: HTMLElement, files: Files, shown: Shown, open: (index: number) => void) => {
  let rows = list(files, shown);
  let current: string | undefined;
  let marking = false;

  const fileAt = (path: string) => files[rows.indices.get(path) ?? -1];

  const decorate = (row: FileTreeVisibleRow): FileTreeRowDecoration | null => {
    if (isHeading(row)) {
      const total = rows.totals.get(row.name) ?? 0;

      return { text: String(total), title: plural(total, 'file') };
    }

    const file = row.kind === 'file' ? fileAt(row.path) : undefined;

    if (!file) {
      return null;
    }

    const { counts, status, title } = describeRow(file);

    return { text: counts, title, parts: [{ text: counts }, { text: status }] };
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
    icons: { set: 'complete', colored: false },
    unsafeCSS: shadowStyles,
    getRowAttributes: (row) => ({
      'data-heading': isHeading(row) ? '' : undefined,
      'data-kind': row.kind === 'file' ? fileAt(row.path)?.kind : undefined,
    }),
    renderRowDecoration: ({ row }) => decorate(row),
    onSelectionChange: () => {
      if (!marking) {
        queueMicrotask(mark);
      }
    },
  });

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

  return {
    narrow(matches: Shown): void {
      rows = list(files, matches);
      current = undefined;
      tree.resetPaths({ preparedInput: rows.input });
    },
    select(index: number): void {
      current = rows.pathOf.get(index);
      mark();

      if (current !== undefined) {
        tree.scrollToPath(current, { focus: !node.matches(':focus-within'), offset: 'nearest' });
      }
    },
    close(): void {
      node.removeEventListener('click', click, { capture: true });
      node.removeEventListener('keydown', blockSelectionKeys, { capture: true });
      tree.cleanUp();
      node.replaceChildren();
    },
  };
};

const RenderTree = Mount.makeStream(
  'RenderTree',
  { args: props },
  (node: HTMLElement, { files, shown }, changes) =>
    Stream.callback<number>(
      Effect.fnUntraced(function* (queue) {
        const open = (index: number) => {
          Queue.offerUnsafe(queue, index);
        };

        let drawn = files;
        let narrowed = shown;
        let tree = draw(node, files, shown, open);

        const close = () => {
          tree.close();
        };

        const follow = ({
          files: next,
          shown: matches,
          selected,
        }: {
          files: Files;
          shown: Shown;
          selected: number;
        }) =>
          Effect.sync(() => {
            if (next !== drawn) {
              tree.close();
              drawn = next;
              tree = draw(node, next, matches, open);
            } else if (matches !== narrowed) {
              tree.narrow(matches);
            }

            narrowed = matches;

            tree.select(selected);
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
