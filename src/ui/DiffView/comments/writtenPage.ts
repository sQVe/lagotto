import type { Gaps } from '../gaps/gaps.ts';
import { waitWhile, readyLimit } from '../kept/waitWhile.ts';
import { pageWith } from '../layout/place.ts';
import type { Layout } from '../layout/place.ts';
import { blockKey } from '../layout/reviewLayout.ts';
import type { Block, Documents, FileEntry } from '../layout/reviewLayout.ts';
import type { MountedBlocks } from '../mounted.ts';
import type { PageCache } from '../pages/pageCache.ts';
import type { PageRenderer } from '../pages/pageRenderer/pageRenderer.ts';
import { aroundOf } from './around.ts';
import type { Comments, KnownText, Writing } from './comments.ts';
import { lastLine } from './lines.ts';
import type { Covered } from './lines.ts';
import { placeInRows } from './rendered.ts';

type Key = ReturnType<typeof blockKey>;

interface Context {
  readonly comments: Pick<Comments, 'editing' | 'find' | 'fits' | 'writing'>;
  readonly signal: AbortSignal;
  readonly files: readonly FileEntry[];
  readonly documents: Pick<Documents, 'loaded' | 'rendered'>;
  readonly gaps: Pick<Gaps, 'partsOf'>;
  readonly cache: Pick<PageCache, 'load'>;
  readonly diffOf: PageRenderer['diffOf'];
  readonly mounted: MountedBlocks;
  readonly blocks: () => readonly Block[];
  readonly layout: () => Layout;
  /** Reads a rendered document that is off screen. */
  readonly readDocument: (index: number) => Promise<void>;
}

/** Knows which page a comment is on while it is being written, also when that page is not drawn. */
export interface WrittenPage {
  /** The page of the comment being written, which stays so that no letter runs a hotkey. */
  readonly now: () => Block | undefined;
  /** Says where a comment is that an older version of the review had open. */
  readonly hold: (id: string, page: Key) => void;
  /** Says what is in the boxes of the comments, for a newer version to go on with. */
  readonly writing: (known: readonly KnownText[]) => Writing;
  /** Reads the page of a comment, so that it can take the cursor at once. The closest come first. */
  readonly find: (id: string, part: number) => Promise<Key | undefined>;
}

export const writtenPage = ({
  comments,
  signal,
  files,
  documents,
  gaps,
  cache,
  diffOf,
  mounted,
  blocks,
  layout,
  readDocument,
}: Context): WrittenPage => {
  /** Where the comment being written was last, for when its page is drawn again. */
  let held: { readonly id: string; readonly page: Key } | undefined;

  /** The row of a rendered document that a comment is under. */
  const rowOf = (comment: Covered & { readonly index: number }) => {
    const rows = documents.loaded.get(comment.index)?.visible ?? [];
    const place = placeInRows(rows, comment);
    const row = place && rows[place.at];

    return row && blocks().find((block) => block.row === row);
  };

  const now = () => {
    const comment = comments.editing();

    const item = Array.from(mounted.values()).find(({ element }) =>
      element.contains(document.activeElement),
    );

    if (!comment) {
      held = undefined;

      return undefined;
    }

    if (item) {
      held = { id: comment.id, page: blockKey(item.block) };
    }

    if (comment.kind === 'file') {
      return blocks().find(
        (block) => block.index === comment.index && block.fileNotes !== undefined,
      );
    }

    const { id, index, under } = comment;

    if (documents.rendered.has(index)) {
      return rowOf(comment);
    }

    const file = files[index];
    const page = held?.id === id ? held.page : undefined;
    const line = { side: under === 'old' ? 'left' : 'right', number: lastLine(comment) } as const;
    // Another layout has other pages.
    const moved = page === undefined ? undefined : file && pageWith(file, line, layout());

    return (
      blocks().find((block) => blockKey(block) === page) ??
      blocks().find((block) => blockKey(block) === moved)
    );
  };

  const codeOf = (index: number) =>
    blocks().filter((block) => block.index === index && block.rows !== undefined);

  const writing = (known: readonly KnownText[]): Writing => {
    const { cursor, ...rest } = comments.writing(known);
    const written = comments.editing();
    const block = now();

    return cursor && written && block
      ? { ...rest, cursor: { ...cursor, part: codeOf(written.index).indexOf(block) } }
      : { ...rest, ...(cursor && { cursor }) };
  };

  const find = async (id: string, part: number) => {
    const written = comments.find(id);

    if (!written) {
      return undefined;
    }

    if (written.kind === 'file') {
      return 'notes' + written.index;
    }

    const end = performance.now() + readyLimit;

    if (documents.rendered.has(written.index)) {
      let isRead = false;

      const finish = () => {
        isRead = true;
      };

      // One that takes longer shows its comment later.
      readDocument(written.index).then(finish).catch(finish);
      await waitWhile(() => performance.now() < end && !isRead, signal);

      return undefined;
    }

    const code = codeOf(written.index).map((block, place) => ({
      block,
      far: Math.abs(place - part),
    }));

    const closest = code.toSorted((one, other) => one.far - other.far);

    const findIn = async ([next, ...others]: typeof closest): Promise<Key | undefined> => {
      if (!next || signal.aborted || performance.now() > end) {
        return undefined;
      }

      const { block } = next;
      // A page that cannot be read says so where it is drawn.
      const [page] = await Promise.allSettled([cache.load(block.page)]);
      const diff = page.status === 'fulfilled' ? diffOf(block, page.value) : null;

      return diff && comments.fits(written, diff, aroundOf(blocks(), gaps, block))
        ? blockKey(block)
        : findIn(others);
    };

    return findIn(closest);
  };

  return {
    now,
    hold(id: string, page: Key): void {
      held = { id, page };
    },
    writing,
    find,
  };
};
