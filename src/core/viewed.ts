import { Schema } from 'effect';

import type { ChangedLines } from './changedLines.ts';
import { savedFormat } from './savedFormat.ts';

export type ViewedFile = ViewedFiles['files'][number];

/** The files a reviewer marked as viewed on one branch, each with what it changed at that time. */
const ViewedFiles = Schema.Struct({
  files: Schema.Array(
    Schema.Struct({ path: Schema.String, lines: Schema.Array(Schema.String), rest: Schema.String }),
  ),
});

export type ViewedFiles = typeof ViewedFiles.Type;

const version = 1;

export const viewedFormat = savedFormat(version, new Map([[version, ViewedFiles]]));

/** Replaces what is known about some files. One without changes is not viewed any more. */
export const markViewed = (
  { files }: ViewedFiles,
  marks: ReadonlyMap<string, ChangedLines | undefined>,
): ViewedFiles => ({
  files: [
    ...files.filter(({ path }) => !marks.has(path)),
    ...Array.from(marks).flatMap(([path, changes]) => (changes ? [{ path, ...changes }] : [])),
  ],
});

/** Whether a file still changes exactly what it did when it was marked. */
export const isStillViewed = (viewed: ViewedFile, now: ChangedLines): boolean =>
  viewed.rest === now.rest &&
  viewed.lines.length === now.lines.length &&
  viewed.lines.every((line, index) => line === now.lines[index]);
