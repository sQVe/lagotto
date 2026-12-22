import { FileDiff, parsePatchFiles } from '@pierre/diffs';

import { diffTheme } from './diffTheme.ts';
import { attachHeader, dockInput } from './fileHeader.ts';
import { horizontal } from './horizontal.ts';
import type { Row } from './markdown.ts';
import { preferred } from './markdownPreference.ts';
import { loadDocument, loadPictures, renderRow, reveal } from './prose.ts';
import {
  canvasHeight,
  canvasScale,
  dockedHeader,
  isPicture,
  layout,
  locate,
  scrollLanding,
} from './reviewLayout.ts';
import type { Block, Documents, FileEntry } from './reviewLayout.ts';
import { pixels, rowHeights } from './rowHeights.ts';
import { selection } from './selection.ts';
import type { Read, Passage } from './selection.ts';
import { setTip } from './Tooltip.ts';

interface Mounted {
  element: HTMLElement;
  viewer?: FileDiff;
  controller: AbortController;
}

interface Readers {
  readonly page: Read;
  readonly base: Read;
  readonly before: Read;
  readonly after: Read;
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
    node.classList.add('pageSummary');
    node.textContent = text.trim().replaceAll('\n', '  ·  ');
    // A long summary wraps, and a short one keeps the space reserved for it.
    node.style.minHeight = pixels(rowHeights.line);
    drawn();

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
  { page: read, base, before, after }: Readers,
  report: { active: (index: number) => void; closed: (indices: readonly number[]) => void },
  initial: readonly number[],
): {
  jump: (index: number) => void;
  visit: (index: number) => void;
  arrange: (next: readonly number[]) => void;
  toggle: (index: number) => void;
  copy: () => void;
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
  node.tabIndex = 0;
  root.replaceChildren(dock, node);
  dockInput(dock, node, signal);

  const heights = new Map<number, number>();
  const passages = new WeakMap<Element, Passage>();
  let listed = initial;

  const { paint, retain, forget, clear, copy } = selection(
    root,
    node,
    read,
    signal,
    passages,
    () => plan.pages,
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

  const failed = new Set<number>();
  const targets = new Map<number, number>();
  const rowNodes = new WeakMap<Element, Row>();
  const defaultRendered = preferred();

  for (const [index, file] of files.entries()) {
    if (file.closed === true) {
      collapsed.add(index);
    }

    const document = defaultRendered && file.markdown === true;

    if (document || isPicture(file)) {
      documents.rendered.add(index);
    }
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
      element.textContent = 'Reading preview…';
      element.style.height = block.height + 'px';

      const load =
        file.picture === true
          ? loadPictures(index, before, after, item.controller.signal)
          : loadDocument(index, file, base, read, item.controller.signal, expansions.get(index));

      load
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

      const expand = (first: number, last: number, upward: boolean) => {
        actions.expand(index, first, last, upward);
      };

      renderRow(element, row, expand, item.controller.signal);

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

    const action = expanded ? 'Collapse file' : 'Expand file';

    if (button && path && button.getAttribute('aria-expanded') !== String(expanded)) {
      button.setAttribute('aria-expanded', String(expanded));
      setTip(button, action, block.file.path);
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
      report.active(next);
    }

    paint();
  };

  const forgetUnlisted = () => {
    for (const [index, document] of documents.loaded) {
      if (!plan.starts.has(index)) {
        const passage = document.passages.values().next().value;

        forget(passage);
      }
    }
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

    clear();
    const opening = collapsed.delete(index);

    if (!opening) {
      collapsed.add(index);
    }

    report.closed([...collapsed]);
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

  const visit = (index: number) => {
    // A pick can arrive together with a filter that leaves its file out.
    if (!plan.starts.has(index)) {
      return;
    }

    chosen = { index, settling: true, scroll: node.scrollTop, viewport: node.clientHeight };
    seek(startOf(index));
    draw();
  };

  root.inert = files.length > 0 && listed.length === 0;
  observer.observe(node);
  draw();

  return {
    toggle,
    copy,
    jump(index: number): void {
      if (plan.starts.has(index) && collapsed.has(index)) {
        changeVisibility(index);
        plan = layout(files, collapsed, heights, documents, listed);
        resize();
      }

      visit(index);
    },
    visit,
    // Files and pages keep their numbers, so the reading position and the open diffs survive.
    arrange(next: readonly number[]): void {
      checkChosen();

      const anchor = anchorAtTop();
      const delta = scrollPosition() - (anchor?.top ?? 0);

      // A picked file that never reached the top must not pull the reader away from the one there.
      if (chosen && scrollPosition() !== startOf(chosen.index)) {
        stopSettling();
      }

      listed = next;
      root.inert = files.length > 0 && listed.length === 0;

      const { pages } = plan;

      plan = layout(files, collapsed, heights, documents, listed);
      retain(pages, plan.pages);
      forgetUnlisted();

      resize();

      if (chosen && !plan.starts.has(chosen.index)) {
        chosen = undefined;
      }

      const picked = chosen ? startOf(chosen.index) : 0;

      if (!holdPosition(anchor, delta)) {
        seek(picked);
      }

      if (picked > scrollPosition() + node.clientHeight) {
        chosen = undefined;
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
