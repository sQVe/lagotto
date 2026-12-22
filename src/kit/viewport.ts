import { FileDiff, parsePatchFiles } from '@pierre/diffs';

import { horizontal } from './horizontal.ts';
import { selection, visibleReader } from './selection.ts';
import type { Read } from './selection.ts';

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
}

interface Mounted {
  element: HTMLElement;
  viewer?: FileDiff;
  controller: AbortController;
}

const header = 38;
const lineHeight = 20;
const margin = 260;

const key = (block: Block) => (block.page < 0 ? -1 - block.index : block.page);

const layout = (
  files: readonly FileEntry[],
  collapsed: Set<number>,
  heights: Map<number, number>,
) => {
  const blocks: Block[] = [];
  const offsets: number[] = [];
  let top = 0;

  for (const [index, file] of files.entries()) {
    offsets.push(top);
    blocks.push({ top, height: header, file, index, page: -1 });
    top += header;

    if (collapsed.has(index)) {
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
): { jump: (index: number) => void; close: () => void } => {
  const controller = new AbortController();
  const { signal } = controller;
  const hidden = new Set<number>();
  const heights = new Map<number, number>();
  const pan = horizontal();
  const paint = selection(node, visibleReader(read, hidden), signal);
  const collapsed = new Set<number>();
  let plan = layout(files, collapsed, heights);
  const mounted = new Map<number, Mounted>();
  const canvas = document.createElement('div');

  canvas.className = 'canvas';
  node.replaceChildren(canvas);
  let current = -1;

  const attach = (block: Block) => {
    const element = document.createElement('div');
    const item: Mounted = { element, controller: new AbortController() };

    mounted.set(key(block), item);
    canvas.append(element);

    if (block.page < 0) {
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
      element.append(button);

      return;
    }

    element.className = 'page';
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
          show(item, block, text, () => {
            const root = element.querySelector('diffs-container')?.shadowRoot;

            root?.querySelectorAll<HTMLElement>('pre > code').forEach((code) => {
              const side = code.hasAttribute('data-additions') ? 'right' : 'left';

              pan(code, block.index + ':' + side, item.controller.signal);
            });

            paint();
          });

          element.style.height = 'auto';
          observer.observe(element);
        }
      })
      .catch(() => {
        element.textContent = 'Cannot load diff. Reload the review.';
      });
  };

  const prune = (needed: Set<number>) => {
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

  const resize = () => {
    const last = plan.offsets.at(-1) ?? 0;

    canvas.style.height = Math.max(plan.top, last + node.clientHeight) + 'px';
  };

  const position = (block: Block, element: HTMLElement) => {
    element.style.top = block.top + 'px';

    if (block.page >= 0) {
      return;
    }

    const end = plan.offsets[block.index + 1] ?? plan.top;

    element.style.height = end - block.top + 'px';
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

    const top = node.scrollTop;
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
    plan = layout(files, collapsed, heights);
    resize();
    node.scrollTop = (plan.offsets[anchor] ?? 0) + delta;
    draw();
  };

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
    const delta = node.scrollTop - (plan.offsets[current] ?? 0);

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

      if (button) {
        toggle(Number(button.dataset.file));
      }
    },
    { signal },
  );

  node.addEventListener('scroll', draw, { signal });

  const observer = new ResizeObserver((entries) => {
    const anchor = plan.blocks[locate(plan.blocks, node.scrollTop)];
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
        heights.set(page, height);
        changed = true;
      }
    }

    if (changed && anchor) {
      const delta = node.scrollTop - anchor.top;

      plan = layout(files, collapsed, heights);
      resize();
      const next = plan.blocks.find((block) => key(block) === key(anchor));

      if (next) {
        node.scrollTop = next.top + delta;
      }
    }

    draw();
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

      node.scrollTop = plan.offsets[index] ?? 0;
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
