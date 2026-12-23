import { Schema } from 'effect';

import type { ChangedLines } from './changedLines.ts';
import { savedFormat } from './savedFormat.ts';

/** A file that Git no longer tracks can be back as a new one, so the path alone is not enough. */
export interface MarkedFile {
  readonly path: string;
  readonly deleted: boolean;
}

export type ViewedFile = ViewedFiles['files'][number];

/** What a marked file changes, or nothing to take its mark away. */
export type NewMark = MarkedFile & { readonly changes: ChangedLines | undefined };

/** The files a reviewer marked as viewed on one branch, each with what it changed at that time. */
const ViewedFiles = Schema.Struct({
  files: Schema.Array(
    Schema.Struct({
      path: Schema.String,
      deleted: Schema.Boolean,
      lines: Schema.Array(Schema.String),
      rest: Schema.String,
    }),
  ),
});

export type ViewedFiles = typeof ViewedFiles.Type;

const version = 1;

export const viewedFormat = savedFormat(version, new Map([[version, ViewedFiles]]));

export const keyOf = ({ path, deleted }: MarkedFile): string => JSON.stringify([path, deleted]);

/** Replaces what is known about some files. */
export const markViewed = ({ files }: ViewedFiles, marks: readonly NewMark[]): ViewedFiles => {
  const marked = new Set(marks.map(keyOf));

  return {
    files: [
      ...files.filter((file) => !marked.has(keyOf(file))),
      ...marks.flatMap(({ changes, ...file }) => (changes ? [{ ...file, ...changes }] : [])),
    ],
  };
};

/** Whether a file still changes exactly what it did when it was marked. */
export const isStillViewed = (viewed: ViewedFile, now: ChangedLines): boolean =>
  viewed.rest === now.rest &&
  viewed.lines.length === now.lines.length &&
  viewed.lines.every((line, index) => line === now.lines[index]);
