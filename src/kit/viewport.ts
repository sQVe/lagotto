import { FileDiff, parsePatchFiles } from '@pierre/diffs';

import { selection } from './selection.ts';
import type { Read } from './selection.ts';

interface FileEntry {
  readonly path: string;
  readonly first: number;
  readonly pages: readonly number[];
  readonly status: string;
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

export const statusNames: Record<string, string> = {
  A: 'Added',
  D: 'Deleted',
  M: 'Modified',
  R: 'Renamed',
  '?': 'Untracked',
  T: 'Type changed',
};

const header = 38;
const lineHeight = 20;
const margin = 260;

const layout = (files: readonly FileEntry[], collapsed: Set<number>) => {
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
      const height = rows * lineHeight;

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

  if (block.file.status === 'A' || block.file.status === '?') {
    fileDiff.type = 'new';
  }

  if (block.file.status === 'D') {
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
  const paint = selection(node, read, signal);
  const collapsed = new Set<number>();
  let plan = layout(files, collapsed);
  const mounted = new Map<Block, Mounted>();
  const canvas = document.createElement('div');

  canvas.className = 'canvas';
  node.replaceChildren(canvas);
  let current = -1;

  const attach = (block: Block) => {
    const tag = block.page < 0 ? 'button' : 'div';
    const element = document.createElement(tag);
    const item: Mounted = { element, controller: new AbortController() };

    mounted.set(block, item);
    canvas.append(element);
    element.style.top = block.top + 'px';
    element.style.height = block.height + 'px';

    if (block.page < 0) {
      element.className = 'fileHeader';
      element.setAttribute('aria-expanded', String(!collapsed.has(block.index)));

      const path = document.createElement('span');

      path.textContent = (collapsed.has(block.index) ? '▸  ' : '▾  ') + block.file.path;
      const status = document.createElement('span');

      status.textContent = statusNames[block.file.status] ?? block.file.status;
      element.append(path, status);

      element.dataset.file = String(block.index);

      return;
    }

    element.className = 'page';
    element.dataset.page = String(block.page);
    element.textContent = 'Loading…';

    read(block.page, item.controller.signal)
      .then((text) => {
        if (mounted.get(block) === item) {
          show(item, block, text, paint);
        }
      })
      .catch(() => {
        element.textContent = 'Cannot load diff. Reload the review.';
      });
  };

  const prune = (needed: Set<Block>) => {
    for (const [block, item] of mounted) {
      if (needed.has(block)) {
        continue;
      }

      item.controller.abort();
      item.viewer?.cleanUp();
      item.element.remove();
      mounted.delete(block);
    }
  };

  const resize = () => {
    const last = plan.offsets.at(-1) ?? 0;

    canvas.style.height = Math.max(plan.top, last + node.clientHeight) + 'px';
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
    const heading = plan.blocks[locate(plan.blocks, plan.offsets[visible.index] ?? 0)];

    if (heading) {
      needed.add(heading);
    }

    prune(needed);

    for (const block of needed) {
      if (!mounted.has(block)) {
        attach(block);
      }

      const item = mounted.get(block);

      if (item && block.page < 0) {
        const end = plan.offsets[block.index + 1] ?? plan.top;

        item.element.style.top = Math.min(end - header, Math.max(block.top, top)) + 'px';
      }
    }

    if (current !== visible.index) {
      current = visible.index;
      active(current);
    }

    paint();
  };

  const toggle = (index: number) => {
    if (collapsed.has(index)) {
      collapsed.delete(index);
    } else {
      collapsed.add(index);
    }

    const delta = node.scrollTop - (plan.offsets[current] ?? 0);

    plan = layout(files, collapsed);

    resize();

    node.scrollTop = (plan.offsets[current] ?? 0) + (index === current ? 0 : delta);
    draw();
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
  const observer = new ResizeObserver(draw);

  observer.observe(node);
  draw();

  return {
    jump(index: number): void {
      if (collapsed.has(index)) {
        toggle(index);
      }

      node.scrollTop = plan.offsets[index] ?? 0;
      draw();
    },
    close(): void {
      observer.disconnect();
      controller.abort();

      for (const item of mounted.values()) {
        item.controller.abort();
        item.viewer?.cleanUp();
      }

      node.replaceChildren();
    },
  };
};
