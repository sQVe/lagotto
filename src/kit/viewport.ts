import { FileDiff, parsePatchFiles } from '@pierre/diffs';

import type { Row } from './markdown.ts';
import { control, loadDocument, renderRow, reveal } from './prose.ts';
import type { DocumentView } from './prose.ts';
import { selection, visibleReader } from './selection.ts';
import type { Read, Passage } from './selection.ts';

interface FileEntry {
  readonly path: string;
  readonly first: number;
  readonly pages: readonly number[];
  readonly label: string;
  readonly kind: string;
  readonly breaks?: readonly number[];
}

interface Block {
  top: number;
  height: number;
  file: FileEntry;
  index: number;
  page: number;
  row?: Row;
  loading?: boolean;
}

interface Mounted {
  element: HTMLElement;
  viewer?: FileDiff;
  controller: AbortController;
}

interface Documents {
  rendered: Set<number>;
  loaded: Map<number, DocumentView>;
  measured: WeakMap<Row, number>;
  estimates: Map<number, number>;
}

const header = 38;
const lineHeight = 20;
const margin = 260;
// Chromium clamps layout dimensions near 33.5 million CSS pixels.
const canvasLimit = 30_000_000;

const key = (block: Block) => {
  if (block.loading === true) {
    return 'loading' + block.index;
  }

  const page = block.page < 0 ? -1 - block.index : block.page;

  return block.row ?? page;
};

const cacheSize = 8;
const previewMin = 64;
const previewMax = 800;
const proseLine = 26;
const gapHeight = 32;
const paragraphHeight = 48;
const preference = 'lagotto.markdown.v1';

const markdown = (file: FileEntry) =>
  /\.(?:md|markdown|mdown)$/iu.test(file.path) && file.pages.length > 0;

const preferred = () => {
  try {
    return localStorage.getItem(preference) !== 'source';
  } catch {
    return true;
  }
};

const layout = (
  files: readonly FileEntry[],
  collapsed: Set<number>,
  heights: Map<number, number>,
  documents: Documents,
) => {
  const blocks: Block[] = [];
  const offsets: number[] = [];
  let top = 0;

  const addDocument = (file: FileEntry, index: number) => {
    const view = documents.loaded.get(index);

    if (!view) {
      const height =
        documents.estimates.get(index) ??
        Math.max(previewMin, Math.min(previewMax, (file.pages[0] ?? 1) * proseLine));

      blocks.push({ top, height, file, index, page: file.first, loading: true });
      top += height;
    } else {
      const start = top;

      for (const row of view.visible) {
        const height = documents.measured.get(row) ?? (row.gap ? gapHeight : paragraphHeight);

        blocks.push({ top, height, file, index, page: file.first + row.page, row });
        top += height;
      }

      documents.estimates.set(index, top - start);
    }
  };

  for (const [index, file] of files.entries()) {
    offsets.push(top);
    blocks.push({ top, height: header, file, index, page: -1 });
    top += header;

    if (collapsed.has(index)) {
      continue;
    }

    if (documents.rendered.has(index)) {
      addDocument(file, index);

      continue;
    }

    for (const [part, rows] of file.pages.entries()) {
      const height = heights.get(file.first + part) ?? rows * lineHeight;

      blocks.push({ top, height, file, index, page: file.first + part });
      top += height;
    }
  }

  return { blocks, offsets, top };
};

const locate = (blocks: Block[], top: number) => {
  let low = 0;
  let high = blocks.length;

  while (low < high) {
    const mid = Math.floor((high + low) / 2);
    const block = blocks[mid];

    if (block && block.top + block.height <= top) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }

  return low;
};

const show = (mounted: Mounted, block: Block, text: string, paint: () => void) => {
  const node = mounted.element;

  const patch = text.startsWith('@@ ')
    ? 'diff --git a/file b/file\n--- a/file\n+++ b/file\n' + text
    : text;

  const fileDiff = parsePatchFiles(patch)[0]?.files[0];

  if (!fileDiff || fileDiff.hunks.length === 0) {
    node.textContent = text.trim().replaceAll('\n', '  ·  ');
    node.title = text;

    return;
  }

  fileDiff.name = block.file.path;

  if (text.startsWith('@@ ')) {
    fileDiff.prevName = block.file.path;
  }

  if (block.file.kind === 'new') {
    fileDiff.type = 'new';
  }

  if (block.file.kind === 'deleted') {
    fileDiff.type = 'deleted';
  }

  const viewer = new FileDiff({
    diffStyle: 'split',
    theme: 'github-dark',
    disableFileHeader: true,
    unsafeCSS:
      '[data-separator], [data-hunk-separator]{display:none!important} [data-line], [data-column-number]{line-height:20px!important} ::highlight(review){background:#285aa5;color:white}',
    onPostRender: () => {
      paint();
    },
  });

  mounted.viewer = viewer;
  node.replaceChildren();
  viewer.render({ fileDiff, containerWrapper: node });
  paint();
};

export const viewport = (
  node: HTMLElement,
  files: readonly FileEntry[],
  read: Read,
  active: (index: number) => void,
  base: Read,
): { jump: (index: number) => void; close: () => void } => {
  const controller = new AbortController();
  const { signal } = controller;
  const hidden = new Set<number>();
  const heights = new Map<number, number>();
  const passages = new WeakMap<Element, Passage>();
  const paint = selection(node, visibleReader(read, hidden), signal, passages);
  const collapsed = new Set<number>();

  const documents: Documents = {
    rendered: new Set(),
    loaded: new Map(),
    measured: new WeakMap(),
    estimates: new Map(),
  };

  const failed = new Set<number>();
  const targets = new Map<number, number>();
  const rowNodes = new WeakMap<Element, Row>();
  const defaultRendered = preferred();

  for (const [index, file] of files.entries()) {
    if (defaultRendered && markdown(file)) {
      documents.rendered.add(index);
    }
  }

  let plan = layout(files, collapsed, heights, documents);
  const mounted = new Map<ReturnType<typeof key>, Mounted>();
  const canvas = document.createElement('div');

  canvas.className = 'canvas';
  node.replaceChildren(canvas);
  let current = -1;

  const attachHeader = (block: Block, element: HTMLElement) => {
    element.className = 'fileExtent';
    const button = document.createElement('button');

    button.className = 'fileHeader';
    button.style.height = header + 'px';
    button.dataset.file = String(block.index);
    const path = document.createElement('span');
    const status = document.createElement('span');

    status.textContent = block.file.label;
    status.title = block.file.label;
    button.append(path, status);
    const bar = document.createElement('div');

    bar.className = 'fileBar';
    bar.style.height = header + 'px';
    bar.append(button);
    element.append(bar);

    if (markdown(block.file)) {
      const index = block.index;
      const rendered = documents.rendered.has(index);

      if (failed.has(index)) {
        const warning = document.createElement('small');

        warning.textContent = 'Preview unavailable';
        bar.append(warning);
      }

      if (rendered && (documents.loaded.get(index)?.expanded.size ?? 0) > 0) {
        bar.append(
          control('Fold context', () => {
            actions.fold(index);
          }),
        );
      }

      for (const mode of ['Source', 'Rendered']) {
        const rich = mode === 'Rendered';

        const option = control(mode, () => {
          actions.switchMode(index, rich);
        });

        option.setAttribute('aria-pressed', String(rendered === rich));
        bar.append(option);
      }

      const save = control('☆', () => {
        try {
          const mode = rendered ? 'rendered' : 'source';

          localStorage.setItem(preference, mode);
          save.textContent = '★';
        } catch {
          save.title = 'Cannot save default';
        }
      });

      save.title = 'Use this view by default for Markdown';
      save.setAttribute('aria-label', save.title);

      if (preferred() === rendered) {
        save.textContent = '★';
      }

      bar.append(save);
    }
  };

  const attach = (block: Block) => {
    const element = document.createElement('div');
    const item: Mounted = { element, controller: new AbortController() };

    mounted.set(key(block), item);
    canvas.append(element);

    if (block.page < 0) {
      attachHeader(block, element);

      return;
    }

    element.className = 'page';
    const { index, file, row } = block;

    if (block.loading === true) {
      element.textContent = 'Reading Markdown…';
      element.style.height = block.height + 'px';

      loadDocument(index, file.first, file.pages.length, base, read, item.controller.signal)
        .then((view) => {
          if (item.controller.signal.aborted) {
            return;
          }

          documents.loaded.set(index, view);
          actions.refresh(index, targets.get(index));
          targets.delete(index);
        })
        .catch(() => {
          if (item.controller.signal.aborted) {
            return;
          }

          failed.add(index);
          actions.switchMode(index, false);
        });

      return;
    }

    if (row) {
      rowNodes.set(element, row);
      element.dataset.height = String(block.height);

      renderRow(
        element,
        row,
        (first, last) => {
          actions.expand(index, first, last);
        },
        () => {
          actions.switchMode(index, false, block.page);
        },
      );

      const text = element.querySelector('.prose');
      const passage = documents.loaded.get(index)?.passages.get(row);

      if (text && passage) {
        passages.set(text, passage);
      }

      observer.observe(element);

      return;
    }

    element.dataset.page = String(block.page);

    if (block.file.breaks?.includes(block.page - block.file.first) === true) {
      element.classList.add('hunkStart');
    }

    element.dataset.height = String(block.height);
    element.style.height = block.height + 'px';
    element.textContent = 'Loading…';

    read(block.page, item.controller.signal)
      .then((text) => {
        if (mounted.get(key(block)) === item) {
          show(item, block, text, paint);
          element.style.height = 'auto';
          observer.observe(element);
        }
      })
      .catch(() => {
        element.textContent = 'Cannot load diff. Reload the review.';
      });
  };

  const prune = (needed: Set<ReturnType<typeof key>>) => {
    for (const [block, item] of mounted) {
      if (needed.has(block)) {
        continue;
      }

      item.controller.abort();
      item.viewer?.cleanUp();
      observer.unobserve(item.element);
      item.element.remove();
      mounted.delete(block);
    }
  };

  let scale = 1;
  const scrollPosition = () => Math.round(node.scrollTop * scale);

  const seek = (top: number) => {
    node.scrollTop = Math.ceil(top / scale);
  };

  const resize = () => {
    const last = plan.offsets.at(-1) ?? 0;
    const viewportHeight = node.clientHeight;
    const logical = Math.max(plan.top - viewportHeight, last);
    const physical = Math.min(logical, canvasLimit - viewportHeight);

    scale = physical > 0 ? logical / physical : 1;
    canvas.style.height = physical + viewportHeight + 'px';
  };

  const position = (block: Block, element: HTMLElement) => {
    const shift = scrollPosition() - node.scrollTop;
    const offset = Math.max(block.top - shift, -margin);

    element.style.top = (block.page < 0 ? offset : block.top - shift) + 'px';

    if (block.page >= 0) {
      return;
    }

    const end = plan.offsets[block.index + 1] ?? plan.top;

    element.style.height = Math.min(canvasLimit, end - shift - offset) + 'px';
    const button = element.querySelector('button');
    const path = button?.firstElementChild;
    const expanded = !collapsed.has(block.index);

    if (button && path && button.getAttribute('aria-expanded') !== String(expanded)) {
      button.setAttribute('aria-expanded', String(expanded));
      path.textContent = (expanded ? '▾  ' : '▸  ') + block.file.path;
    }
  };

  const draw = () => {
    resize();

    const top = scrollPosition();
    const visible = plan.blocks[locate(plan.blocks, top)];

    if (visible === undefined) {
      return;
    }

    const first = locate(plan.blocks, top - margin);
    const last = locate(plan.blocks, top + node.clientHeight + margin);
    const needed = new Set(plan.blocks.slice(first, last + 1));
    const leading = plan.blocks[first] ?? visible;
    const heading = plan.blocks[locate(plan.blocks, plan.offsets[leading.index] ?? 0)];

    if (heading) {
      needed.add(heading);
    }

    const keys = new Set(Array.from(needed, key));

    if (documents.loaded.size > cacheSize) {
      const inView = new Set(Array.from(needed, (block) => block.index));

      for (const index of documents.loaded.keys()) {
        if (!inView.has(index)) {
          documents.loaded.delete(index);
        }
      }

      plan = layout(files, collapsed, heights, documents);
    }

    prune(keys);

    for (const block of needed) {
      if (!mounted.has(key(block))) {
        attach(block);
      }

      const item = mounted.get(key(block));

      if (item) {
        position(block, item.element);
      }
    }

    if (current !== visible.index) {
      current = visible.index;
      active(current);
    }

    paint();
  };

  const rebuild = (anchor: number, delta: number) => {
    plan = layout(files, collapsed, heights, documents);
    resize();
    seek((plan.offsets[anchor] ?? 0) + delta);
    draw();
  };

  const refresh = (index: number, page?: number) => {
    const anchor = plan.blocks[locate(plan.blocks, scrollPosition())];
    const delta = scrollPosition() - (anchor?.top ?? 0);
    const keep = new Set(mounted.keys());

    for (const [id, item] of mounted) {
      const row = rowNodes.get(item.element);

      if (row && documents.loaded.get(index)?.passages.has(row) === true) {
        keep.delete(id);
      }
    }

    keep.delete(-1 - index);
    prune(keep);
    plan = layout(files, collapsed, heights, documents);
    resize();

    const target = plan.blocks.find((block) => {
      const changed = !block.row || block.row.changed;

      return block.index === index && block.page === page && changed;
    });

    const retained = anchor && plan.blocks.find((block) => key(block) === key(anchor));

    if (target) {
      seek(target.top - header);
    } else if (retained) {
      seek(retained.top + delta);
    } else if (current === index) {
      seek(plan.offsets[index] ?? 0);
    }

    draw();
  };

  const switchMode = (index: number, rich: boolean, page?: number) => {
    if (rich === documents.rendered.has(index)) {
      return;
    }

    const focus = plan.blocks[locate(plan.blocks, scrollPosition() + header)];
    const destination = page ?? (focus?.index === index ? focus.page : undefined);

    if (rich) {
      failed.delete(index);
      documents.rendered.add(index);

      if (destination !== undefined) {
        targets.set(index, destination);
      }
    } else {
      documents.rendered.delete(index);
      targets.delete(index);
    }

    refresh(index, destination);
  };

  const expand = (index: number, first: number, last: number) => {
    const view = documents.loaded.get(index);

    if (!view) {
      return;
    }

    reveal(view, first, last);
    refresh(index);
  };

  const fold = (index: number) => {
    const view = documents.loaded.get(index);

    if (!view) {
      return;
    }

    view.expanded.clear();
    reveal(view, 0, -1);
    refresh(index);
  };

  const actions = { refresh, switchMode, expand, fold };

  const changeVisibility = (index: number) => {
    const file = files[index];

    if (!file) {
      return;
    }

    const opening = collapsed.delete(index);

    if (!opening) {
      collapsed.add(index);
    }

    for (const part of file.pages.keys()) {
      const page = file.first + part;

      if (opening) {
        hidden.delete(page);
      } else {
        hidden.add(page);
      }
    }
  };

  const toggle = (index: number) => {
    changeVisibility(index);
    const delta = scrollPosition() - (plan.offsets[current] ?? 0);

    const offset = index === current ? 0 : delta;

    rebuild(current, offset);
  };

  canvas.addEventListener(
    'click',
    (event) => {
      if (!(event.target instanceof Element)) {
        return;
      }

      const button = event.target.closest('button');

      if (button?.dataset.file !== undefined) {
        toggle(Number(button.dataset.file));
      }
    },
    { signal },
  );

  node.addEventListener('scroll', draw, { signal });

  const observer = new ResizeObserver((entries) => {
    const anchor = plan.blocks[locate(plan.blocks, scrollPosition())];
    let changed = false;

    for (const entry of entries) {
      const element = entry.target;

      if (!(element instanceof HTMLElement) || element === node) {
        continue;
      }

      const page = Number(element.dataset.page);
      const height = element.offsetHeight;

      if (height > 0 && height !== Number(element.dataset.height)) {
        element.dataset.height = String(height);
        const row = rowNodes.get(element);

        if (row) {
          documents.measured.set(row, height);
        } else {
          heights.set(page, height);
        }

        changed = true;
      }
    }

    if (changed && anchor) {
      const delta = scrollPosition() - anchor.top;

      plan = layout(files, collapsed, heights, documents);
      resize();
      const next = plan.blocks.find((block) => key(block) === key(anchor));

      if (next) {
        seek(next.top + delta);
      }
    }

    requestAnimationFrame(() => {
      if (!signal.aborted) {
        draw();
      }
    });
  });

  observer.observe(node);
  draw();

  return {
    jump(index: number): void {
      if (collapsed.has(index)) {
        changeVisibility(index);
        rebuild(index, 0);

        return;
      }

      seek(plan.offsets[index] ?? 0);
      draw();
    },
    close(): void {
      observer.disconnect();
      controller.abort();

      prune(new Set());
      node.replaceChildren();
    },
  };
};
