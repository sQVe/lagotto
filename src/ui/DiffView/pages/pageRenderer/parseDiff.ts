import { parsePatchFiles } from '@pierre/diffs';
import type { FileDiffMetadata } from '@pierre/diffs';

import type { Layout } from '../../layout/place.ts';
import type { Block } from '../../layout/reviewLayout.ts';
import { pairLines } from './linePairs.ts';
import type { Width } from './linePairs.ts';

const continues = ({ file, page }: Pick<Block, 'file' | 'page'>) => {
  const layout = file.unified && page >= file.unified.first ? file.unified : file;
  const next = page - layout.first + 1;

  return next < layout.pages.length && layout.breaks?.includes(next) !== true;
};

/**
 * With whitespace hidden, Git can note a missing final newline at an unchanged line that the old
 * version goes on after. Pierre then takes the line break from both versions, draws the next removed
 * line as a part of this one, and says below the last one that the old version has no final newline.
 */
const endLines = (diff: FileDiffMetadata, block: Pick<Block, 'file' | 'page'>) => {
  const { deletionLines: lines } = diff;
  const [hunk] = diff.hunks;

  if (hunk?.noEOFCRDeletions !== true) {
    return;
  }

  const sharedEnd = hunk.hunkContent.at(-1)?.type === 'context';
  const count = sharedEnd && continues(block) ? lines.length : lines.length - 1;

  for (const [index, line] of lines.entries()) {
    if (index < count && !line.endsWith('\n')) {
      lines[index] = line + '\n';
      diff.deletionCharacterCount++;
    }
  }

  if (lines.at(-1)?.endsWith('\n') === true) {
    hunk.noEOFCRDeletions = false;
  }
};

/**
 * HTML drops a NUL, and places in a drawn line are looked up in the text from Git. This takes as many
 * characters, shows as little, and cannot break a line.
 */
const unseen = '\u2060';

export const parseDiff = (
  block: Pick<Block, 'file' | 'page'>,
  text: string,
  session: number,
  drawing: Width & { readonly layout: Layout },
): FileDiffMetadata | null => {
  const patch = text.startsWith('@@ ')
    ? 'diff --git a/file b/file\n--- a/file\n+++ a/file\n' + text
    : text;

  const drawable = patch.replaceAll('\0', unseen);
  const fileDiff = parsePatchFiles(drawable)[0]?.files[0];

  if (!fileDiff || fileDiff.hunks.length === 0) {
    return null;
  }

  endLines(fileDiff, block);

  if (drawing.layout === 'split') {
    pairLines(fileDiff, drawing);
  }

  fileDiff.name = block.file.path;
  fileDiff.cacheKey = session + ':' + block.page;

  if (text.startsWith('@@ ')) {
    fileDiff.prevName = block.file.path;
  }

  if (block.file.kind === 'new') {
    fileDiff.type = 'new';
  }

  if (block.file.kind === 'deleted') {
    fileDiff.type = 'deleted';
  }

  return fileDiff;
};
