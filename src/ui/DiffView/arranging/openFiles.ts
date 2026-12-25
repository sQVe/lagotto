import { isPicture } from '../layout/reviewLayout.ts';
import type { Documents, FileEntry } from '../layout/reviewLayout.ts';

interface OpenFiles {
  /** The closed files. */
  readonly collapsed: Set<number>;
  readonly documents: Documents;
}

/** Which files the review closes at first, and which documents it shows as a preview. */
export const openFiles = (
  files: readonly FileEntry[],
  isRendered: (index: number) => boolean,
): OpenFiles => {
  const collapsed = new Set<number>();
  const rendered = new Set<number>();

  for (const [index, file] of files.entries()) {
    if (file.closed === true) {
      collapsed.add(index);
    }

    const isDocument = file.markdown === true || file.image === true;

    if (isDocument ? isRendered(index) : isPicture(file)) {
      rendered.add(index);
    }
  }

  return {
    collapsed,
    documents: {
      rendered,
      loaded: new Map(),
      measured: new WeakMap(),
      estimates: new Map(),
    },
  };
};
