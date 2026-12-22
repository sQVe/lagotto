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

const props = { files: Schema.Array(TreeFile), selected: Schema.Int };

type Files = typeof props.files.Type;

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

const draw = (node: HTMLElement, files: Files, open: (index: number) => void) => {
  const paths = treePaths(files);
  const indices = new Map(paths.map((path, index) => [path, index]));
  const totals = new Map<string, number>();
  let current: string | undefined;
  let marking = false;

  for (const { group } of files) {
    totals.set(group, (totals.get(group) ?? 0) + 1);
  }

  const fileAt = (path: string) => files[indices.get(path) ?? -1];

  const decorate = (row: FileTreeVisibleRow): FileTreeRowDecoration | null => {
    if (isHeading(row)) {
      const total = totals.get(row.name) ?? 0;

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
    preparedInput: preparePresortedFileTreeInput(paths),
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
    const index = path === undefined ? undefined : indices.get(path);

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
    select(index: number): void {
      current = paths[index];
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
  (node: HTMLElement, { files }, changes) =>
    Stream.callback<number>(
      Effect.fnUntraced(function* (queue) {
        const open = (index: number) => {
          Queue.offerUnsafe(queue, index);
        };

        let drawn = files;
        let tree = draw(node, files, open);

        const close = () => {
          tree.close();
        };

        const follow = ({ files: next, selected }: { files: Files; selected: number }) =>
          Effect.sync(() => {
            if (next !== drawn) {
              tree.close();
              drawn = next;
              tree = draw(node, next, open);
            }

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
