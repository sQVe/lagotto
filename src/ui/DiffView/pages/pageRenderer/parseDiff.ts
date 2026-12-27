import { parsePatchFiles } from '@pierre/diffs';
import type { FileDiffMetadata } from '@pierre/diffs';

import type { Block } from '../../layout/reviewLayout.ts';

/**
 * With whitespace hidden, Git can note a missing final newline at an unchanged line that the old
 * version goes on after. Pierre then takes the line break from both versions, draws the next removed
 * line as a part of this one, and says below the last one that the old version has no final newline.
 */
const endLines = (diff: FileDiffMetadata) => {
  const { deletionLines: lines } = diff;

  for (const [index, line] of lines.entries()) {
    if (index < lines.length - 1 && !line.endsWith('\n')) {
      lines[index] = line + '\n';
      diff.deletionCharacterCount++;
    }
  }

  const [hunk] = diff.hunks;

  if (hunk && lines.at(-1)?.endsWith('\n') === true) {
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
): FileDiffMetadata | null => {
  const patch = text.startsWith('@@ ')
    ? 'diff --git a/file b/file\n--- a/file\n+++ a/file\n' + text
    : text;

  const drawable = patch.replaceAll('\0', unseen);
  const fileDiff = parsePatchFiles(drawable)[0]?.files[0];

  if (!fileDiff || fileDiff.hunks.length === 0) {
    return null;
  }

  endLines(fileDiff);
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
