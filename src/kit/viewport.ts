import { FileDiff, parsePatchFiles } from '@pierre/diffs';

import { diffTheme } from './diffTheme.ts';
import { attachHeader, dockInput } from './fileHeader.ts';
import { horizontal } from './horizontal.ts';
import type { Row } from './markdown.ts';
import { preferred } from './markdownPreference.ts';
import { loadDocument, renderRow, reveal } from './prose.ts';
import {
  arrange,
  canvasHeight,
  canvasScale,
  dockedHeader,
  layout,
  locate,
  pagesInOrder,
  scrollLanding,
} from './reviewLayout.ts';
import type { Arrangement, Block, Documents, FileEntry } from './reviewLayout.ts';
import { pixels, rowHeights } from './rowHeights.ts';
import { selection, visibleReader } from './selection.ts';
import type { Read, Passage } from './selection.ts';

interface Mounted {
  element: HTMLElement;
  viewer?: FileDiff;
  controller: AbortController;
}

const margin = 260;
// Zoom can lower Chromium’s canvas limit. Scale against the scroll range it actually exposes.
const canvasLimit = 30_000_000;

const key = (block: Block) => {
  if (block.loading === true) {
    return 'loading' + block.index;
  }

  const page = block.page < 0 ? -1 - block.index : block.page;

  return block.row ?? page;
};

const cacheSize = 8;

const show = (
  mounted: Mounted,
  block: Block,
  text: string,
  paint: () => void,
  drawn: () => void,
) => {
  const node = mounted.element;

  const patch = text.startsWith('@@ ')
    ? 'diff --git a/file b/file\n--- a/file\n+++ b/file\n' + text
    : text;

  const fileDiff = parsePatchFiles(patch)[0]?.files[0];

  if (!fileDiff || fileDiff.hunks.length === 0) {
    node.classList.remove('pageLoading');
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

  const continuation = block.page + 1 < block.file.first + block.file.pages.length;

  node.classList.toggle('pageContinues', continuation);

  const viewer = new FileDiff({
    diffStyle: 'split',
    ...diffTheme,
    disableFileHeader: true,
    onPostRender: (_container, _viewer, phase) => {
      if (phase === 'mount') {
        drawn();
      }

      paint();
    },
  });

  mounted.viewer = viewer;
  node.classList.remove('pageLoading');
  node.replaceChildren();
  viewer.render({ fileDiff, containerWrapper: node });
  paint();
};

export const viewport = (
  root: HTMLElement,
  files: readonly FileEntry[],
  read: Read,
  active: (index: number) => void,
  base: Read,
  initial: Arrangement,
): {
  jump: (index: number) => void;
  arrange: (next: Arrangement) => void;
  close: () => void;
} => {
  const controller = new AbortController();
  const { signal } = controller;
  const dock = document.createElement('div');
  const node = document.createElement('div');

  dock.className = 'fileDock';
  dock.style.height = pixels(rowHeights.fileHeader);
  node.className = 'diff';
  node.style.setProperty('--size-line', pixels(rowHeights.line));
  node.style.setProperty('--diffs-scrollbar-gutter-override', pixels(rowHeights.scrollbar));
  node.tabIndex = 0;
  root.replaceChildren(dock, node);
  dockInput(dock, node, signal);

  const hidden = new Set<number>();
  const heights = new Map<number, number>();
  const passages = new WeakMap<Element, Passage>();
  let arrangement = initial;
  let listed = arrange(files.length, arrangement);
  let shown = new Set(listed);
  let pageAt = pagesInOrder(files, arrangement.order);
  let placeOf = new Map(pageAt.map((page, place) => [page, place]));

  const { paint, clear, forget, drop } = selection(
    root,
    node,
    visibleReader(read, hidden),
    signal,
    passages,
    { placeOf: (page) => placeOf.get(page) ?? page, pageAt: (place) => pageAt[place] ?? place },
  );

  const pan = horizontal();
  const collapsed = new Set<number>();

  const documents: Documents = {
    rendered: new Set(),
    loaded: new Map(),
    measured: new WeakMap(),
    estimates: new Map(),
  };

  const expansions = new Map<number, Set<number>>();

  const syncHidden = (index: number) => {
    const file = files[index];

    if (!file) {
      return;
    }

    const left = !shown.has(index);
    const invisible = left || collapsed.has(index) || documents.rendered.has(index);

    for (const part of file.pages.keys()) {
      const page = file.first + part;

      if (invisible) {
        hidden.add(page);
      } else {
        hidden.delete(page);
      }
    }
  };

  const failed = new Set<number>();
  const targets = new Map<number, number>();
  const rowNodes = new WeakMap<Element, Row>();
  const defaultRendered = preferred();

  for (const [index, file] of files.entries()) {
    if (file.closed === true) {
      collapsed.add(index);
    }

    if (defaultRendered && file.markdown === true) {
      documents.rendered.add(index);
    }

    syncHidden(index);
  }

  let plan = layout(files, collapsed, heights, documents, listed);
  const startOf = (index: number) => plan.starts.get(index) ?? 0;
  const mounted = new Map<ReturnType<typeof key>, Mounted>();
  const canvas = document.createElement('div');

  canvas.className = 'canvas';
  node.replaceChildren(canvas);

  let current = -1;
  let reported = -1;

  const headerState = (index: number) => {
    const hasHiddenEdits = documents.loaded.get(index)?.rows.some((row) => row.hidden) ?? false;

    return {
      ...actions,
      rendered: documents.rendered.has(index),
      failed: failed.has(index),
      hidden: hasHiddenEdits,
      expanded: (expansions.get(index)?.size ?? 0) > 0,
    };
  };

  const attach = (block: Block) => {
    const element = document.createElement('div');
    const item: Mounted = { element, controller: new AbortController() };

    mounted.set(key(block), item);
    canvas.append(element);

    if (block.page < 0) {
      attachHeader(block, element, headerState(block.index));

      return;
    }

    element.className = 'page';
    const { index, file, row } = block;

    if (block.loading === true) {
      element.textContent = 'Reading Markdown…';
      element.style.height = block.height + 'px';

      loadDocument(index, file, base, read, item.controller.signal, expansions.get(index))
        .then((view) => {
          if (item.controller.signal.aborted) {
            return;
          }

          documents.loaded.set(index, view);
          const destination = current === index ? targets.get(index) : undefined;

          targets.delete(index);
          actions.refresh(index, destination);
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

      renderRow(element, row, (first, last, upward) => {
        actions.expand(index, first, last, upward);
      });

      const text = element.querySelector('.prose');
      const passage = documents.loaded.get(index)?.passages.get(row);

      if (text instanceof HTMLElement && row.tableStart !== undefined) {
        pan(text, index + ':table:' + row.tableStart, item.controller.signal);
      }

      if (text && passage) {
        passages.set(text, passage);
      }

      observer.observe(element);

      return;
    }

    element.dataset.page = String(block.page);

    if (block.hunkStart === true) {
      element.classList.add('hunkStart');
    }

    element.dataset.height = String(block.height);
    element.style.height = block.height + 'px';
    element.textContent = 'Loading…';
    element.classList.add('pageLoading');

    read(block.page, item.controller.signal)
      .then((text) => {
        if (mounted.get(key(block)) === item) {
          const repaint = () => {
            const shadow = element.querySelector('diffs-container')?.shadowRoot;

            shadow?.querySelectorAll<HTMLElement>('pre > code').forEach((code) => {
              const side = code.hasAttribute('data-additions') ? 'right' : 'left';

              pan(code, block.index + ':' + side, item.controller.signal);
            });

            paint();
          };

          // The first diff waits for the highlighter. Until it is drawn, keep the reserved height.
          show(item, block, text, repaint, () => {
            element.style.height = 'auto';
            observer.observe(element);
          });
        }
      })
      .catch(() => {
        element.classList.remove('pageLoading');
        element.textContent = 'Cannot load diff. Reload the review.';
      });
  };

  const prune = (needed: Set<ReturnType<typeof key>>) => {
    for (const [block, item] of mounted) {
      if (needed.has(block)) {
        continue;
      }

      if (item.element.contains(document.activeElement)) {
        node.focus({ preventScroll: true });
      }

      item.controller.abort();
      item.viewer?.cleanUp();
      observer.unobserve(item.element);
      item.element.remove();
      mounted.delete(block);
    }
  };

  let scale = 1;
  let maximum = 0;
  let pinned: { row: Row; scroll: number } | undefined;
  // A file near the end cannot reach the top, so the picked file stays the active one until the
  // reader scrolls away.
  let chosen: { index: number; settling: boolean; scroll: number; viewport: number } | undefined;

  const landing = scrollLanding();
  const scrollPosition = () => landing.read(node.scrollTop, scale, maximum);

  const trackChosen = () => {
    if (chosen) {
      chosen.scroll = node.scrollTop;
      chosen.viewport = node.clientHeight;
    }
  };

  const checkChosen = () => {
    if (!chosen || node.scrollTop === chosen.scroll) {
      return;
    }

    // A taller window pulls the end of the review down without the reader scrolling.
    const resized = node.clientHeight !== chosen.viewport;
    const atEnd = node.scrollTop >= node.scrollHeight - node.clientHeight - 1;

    if (!resized || !atEnd) {
      chosen = undefined;
    }
  };

  // Once the reader works inside a file, content that loads later must not move it.
  const stopSettling = () => {
    if (chosen) {
      chosen.settling = false;
    }
  };

  const seek = (top: number) => {
    node.scrollTop = top / scale;
    landing.record(node.scrollTop, top);
    trackChosen();
  };

  const resize = () => {
    const viewportHeight = node.clientHeight;
    const height = canvasHeight(plan.top, viewportHeight);

    maximum = height - viewportHeight;
    canvas.style.height = Math.min(height, canvasLimit) + 'px';
    scale = canvasScale(height, viewportHeight, node.scrollHeight - viewportHeight);
    trackChosen();
  };

  const keepPosition = (block: Block, delta: number) => {
    const start = block.page < 0 ? 0 : startOf(block.index);
    const top = Math.max(start, block.top + delta);

    seek(top);

    if (block.row && pinned?.row === block.row) {
      pinned.scroll = scrollPosition();
    }
  };

  // Holds the content still after a new layout, or moves a picked file as near the top as it can be.
  const holdPosition = (anchor: Block | undefined, delta: number): boolean => {
    if (chosen?.settling === true) {
      seek(startOf(chosen.index));

      return true;
    }

    const retained = anchor && plan.blocks.find((block) => key(block) === key(anchor));

    if (retained) {
      keepPosition(retained, delta);
    }

    return retained !== undefined;
  };

  const position = (block: Block, element: HTMLElement) => {
    const shift = scrollPosition() - node.scrollTop;

    element.style.top = block.top - shift + 'px';

    if (block.page >= 0) {
      element.classList.toggle('groupStart', block.groupStart === true);
      element.classList.toggle('codeContinuation', block.codeContinuation === true);

      return;
    }

    const button = element.querySelector('button');
    const path = button?.firstElementChild;
    const expanded = !collapsed.has(block.index);

    if (button && path && button.getAttribute('aria-expanded') !== String(expanded)) {
      button.setAttribute('aria-expanded', String(expanded));
      path.textContent = (expanded ? '▾  ' : '▸  ') + block.file.path;
    }
  };

  const evict = (needed: Set<Block>) => {
    if (documents.loaded.size > cacheSize) {
      let evicted = false;
      const inView = new Set(Array.from(needed, (block) => block.index));

      for (const [index, document] of documents.loaded) {
        if (documents.loaded.size <= cacheSize) {
          break;
        }

        if (!inView.has(index)) {
          const passage = document.passages.values().next().value;

          forget(passage);
          documents.loaded.delete(index);
          evicted = true;
        }
      }

      if (evicted) {
        plan = layout(files, collapsed, heights, documents, listed);
        resize();
      }
    }
  };

  const dockHeader = (block: Block) => {
    const heading = mounted.get(key(block))?.element;

    if (heading && heading.parentElement !== dock) {
      const previous = dock.firstElementChild;
      const focused = document.activeElement;
      const incoming = focused instanceof HTMLElement && heading.contains(focused);

      if (previous) {
        if (previous.contains(focused)) {
          node.focus({ preventScroll: true });
        }

        canvas.append(previous);
      }

      dock.append(heading);

      if (incoming) {
        focused.focus({ preventScroll: true });
      }
    }
  };

  const draw = () => {
    checkChosen();

    const previousScale = scale;
    const previousTop = scrollPosition();

    resize();

    if (previousScale !== scale) {
      seek(previousTop);
    }

    const top = scrollPosition();
    const visible = dockedHeader(plan.headers, top);

    if (visible === undefined) {
      prune(new Set());
      current = -1;
      reported = -1;

      return;
    }

    const first = locate(plan.blocks, top - margin);
    const last = locate(plan.blocks, top + node.clientHeight + margin);
    const needed = new Set([visible, ...plan.blocks.slice(first, last + 1)]);

    const keys = new Set(Array.from(needed, key));

    evict(needed);
    prune(keys);

    let cursor: Element | null = null;

    for (const block of needed) {
      if (!mounted.has(key(block))) {
        attach(block);
      }

      const item = mounted.get(key(block));

      if (!item) {
        continue;
      }

      position(block, item.element);

      if (block === visible) {
        dockHeader(visible);
        cursor = canvas.firstElementChild;
      } else {
        if (item.element !== cursor) {
          canvas.insertBefore(item.element, cursor);
        }

        cursor = item.element.nextElementSibling;
      }
    }

    current = visible.index;
    const next = chosen?.index ?? current;

    if (reported !== next) {
      reported = next;
      active(next);
    }

    paint();
  };

  const rebuild = (anchor: number, delta: number) => {
    plan = layout(files, collapsed, heights, documents, listed);
    resize();
    seek(startOf(anchor) + delta);

    draw();
  };

  const anchorAtTop = () => {
    if (pinned && pinned.scroll === scrollPosition()) {
      const match = plan.blocks.find((block) => block.row === pinned?.row);

      if (match) {
        return match;
      }
    }

    pinned = undefined;
    const first = locate(plan.blocks, scrollPosition());
    const top = plan.blocks[first];

    if (!top?.row?.gap) {
      return top;
    }

    return plan.blocks[first + 1] ?? plan.blocks[first - 1];
  };

  const invalidate = (index: number) => {
    const keep = new Set(mounted.keys());

    for (const [id, item] of mounted) {
      const row = rowNodes.get(item.element);

      if (row && documents.loaded.get(index)?.passages.has(row) === true) {
        keep.delete(id);
      }
    }

    keep.delete(-1 - index);
    prune(keep);
  };

  const restoreFocus = (index: number, focused: Element | null) => {
    if (focused) {
      const mode = focused.getAttribute('value');
      const fallback = focused.matches('.fileHeader') ? '.fileHeader' : '[aria-pressed=true]';
      const selector = mode === null ? fallback : `button[value="${CSS.escape(mode)}"]`;

      mounted
        .get(-1 - index)
        ?.element.querySelector<HTMLButtonElement>(selector)
        ?.focus({ preventScroll: true });
    }
  };

  const refresh = (index: number, page?: number, pin?: Row) => {
    checkChosen();

    const anchor = pin ? plan.blocks.find((block) => block.row === pin) : anchorAtTop();
    const focused = mounted.get(-1 - index)?.element.querySelector(':focus') ?? null;
    const delta = scrollPosition() - (anchor?.top ?? 0);

    pinned = pin ? { row: pin, scroll: scrollPosition() } : undefined;
    invalidate(index);
    plan = layout(files, collapsed, heights, documents, listed);
    resize();

    const target = plan.blocks.find((block) => {
      const changed = !block.row || block.row.changed;

      if (!changed || block.index !== index || page === undefined) {
        return false;
      }

      return block.page === page || block.row?.editPages.includes(page - block.file.first) === true;
    });

    if (target) {
      seek(target.top);
    } else if (!holdPosition(anchor, delta) && current === index) {
      seek(startOf(index));
    }

    draw();

    restoreFocus(index, focused);
  };

  const switchMode = (index: number, rich: boolean) => {
    if (rich === documents.rendered.has(index)) {
      return;
    }

    const focus = plan.blocks[locate(plan.blocks, scrollPosition())];
    const destination = focus?.index === index && focus.page >= 0 ? focus.page : undefined;

    if (rich) {
      failed.delete(index);
      documents.rendered.add(index);

      if (destination !== undefined && !documents.loaded.has(index)) {
        targets.set(index, destination);
      }
    } else {
      documents.rendered.delete(index);
      targets.delete(index);
    }

    stopSettling();
    syncHidden(index);
    refresh(index, destination);
  };

  const focusExpansion = (
    remaining: Row | undefined,
    revealed: Row | undefined,
    trigger: HTMLButtonElement,
  ) => {
    const buttons = remaining && mounted.get(remaining)?.element.querySelectorAll('button');

    const repeat = Array.from(buttons ?? []).find(
      (button) => button.textContent === trigger.textContent,
    );

    const target = repeat ?? buttons?.[0] ?? (revealed && mounted.get(revealed)?.element);

    if (target) {
      if (!(target instanceof HTMLButtonElement)) {
        target.tabIndex = -1;
      }

      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'nearest' });
    }
  };

  const expand = (index: number, first: number, last: number, upwards: boolean) => {
    const view = documents.loaded.get(index);

    if (!view) {
      return;
    }

    const pin = upwards && index === current ? view.rows[last + 1] : undefined;

    const trigger = document.activeElement;
    const restore = trigger instanceof HTMLButtonElement && trigger.closest('.fold') !== null;

    stopSettling();
    reveal(view, first, last);
    expansions.set(index, view.expanded);
    refresh(index, undefined, pin);

    if (restore) {
      const remaining = view.visible.find(
        (row) => row.gap?.last === first - 1 || row.gap?.first === last + 1,
      );

      const revealed = view.rows[upwards ? last : first];

      focusExpansion(remaining, revealed, trigger);
    }
  };

  const fold = (index: number) => {
    const view = documents.loaded.get(index);

    stopSettling();
    expansions.get(index)?.clear();
    expansions.delete(index);

    if (view) {
      reveal(view, 0, -1);
    }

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

    syncHidden(index);
  };

  const toggle = (index: number) => {
    checkChosen();
    stopSettling();
    changeVisibility(index);
    const delta = scrollPosition() - startOf(current);

    const offset = index === current ? 0 : delta;

    rebuild(current, offset);
  };

  root.addEventListener(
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
    checkChosen();

    const anchor = anchorAtTop();
    let changed = chosen !== undefined && chosen.viewport !== node.clientHeight;

    for (const entry of entries) {
      const element = entry.target;

      if (!(element instanceof HTMLElement) || element === node) {
        continue;
      }

      const page = Number(element.dataset.page);
      const height = entry.borderBoxSize[0]?.blockSize ?? element.getBoundingClientRect().height;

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

      plan = layout(files, collapsed, heights, documents, listed);
      resize();
      holdPosition(anchor, delta);
    }

    requestAnimationFrame(() => {
      if (!signal.aborted) {
        draw();
      }
    });
  });

  root.inert = files.length > 0 && listed.length === 0;
  observer.observe(node);
  draw();

  return {
    jump(index: number): void {
      // A pick can arrive together with a filter that leaves its file out.
      if (!shown.has(index)) {
        return;
      }

      chosen = { index, settling: true, scroll: node.scrollTop, viewport: node.clientHeight };

      if (collapsed.has(index)) {
        changeVisibility(index);
        rebuild(index, 0);

        return;
      }

      seek(startOf(index));
      draw();
    },
    // Files and pages keep their numbers, so the reading position and the open diffs survive.
    arrange(next: Arrangement): void {
      checkChosen();

      const anchor = anchorAtTop();
      const delta = scrollPosition() - (anchor?.top ?? 0);

      listed = arrange(files.length, next);
      shown = new Set(listed);

      if (chosen && !shown.has(chosen.index)) {
        chosen = undefined;
      }

      if (next.order !== arrangement.order) {
        clear();
        pageAt = pagesInOrder(files, next.order);
        placeOf = new Map(pageAt.map((page, place) => [page, place]));
      }

      arrangement = next;

      for (const index of files.keys()) {
        syncHidden(index);
      }

      // Copying must never include a file that is no longer on screen.
      drop(hidden);

      for (const [index, document] of documents.loaded) {
        if (!shown.has(index)) {
          const passage = document.passages.values().next().value;

          forget(passage);
        }
      }

      root.inert = files.length > 0 && listed.length === 0;

      plan = layout(files, collapsed, heights, documents, listed);
      resize();

      if (!holdPosition(anchor, delta)) {
        seek(0);
      }

      draw();
    },
    close(): void {
      observer.disconnect();
      controller.abort();

      prune(new Set());
      root.replaceChildren();
    },
  };
};
