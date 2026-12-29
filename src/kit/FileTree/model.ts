import { Schema } from 'effect';
import { UiSchema } from 'effect/ui';

export interface Whitespace {
  readonly hideWhitespace: boolean;
  readonly exposed: readonly number[];
}

export interface View extends Whitespace {
  readonly moves: number;
  readonly open: boolean;
  readonly grouped: boolean;
  readonly filtering: boolean;
  readonly sections: readonly Section[];
  readonly outside: number | undefined;
  readonly viewed: readonly number[];
  readonly changed: readonly number[];
  readonly queue: readonly { readonly index: number; readonly off: boolean }[];
  readonly cleared: readonly { readonly index: number; readonly changed: boolean }[];
  /** Files with comments. */
  readonly commented: readonly number[];
  readonly actions: readonly Action[];
  readonly parts: readonly { readonly index: number; readonly left: number }[];
  readonly updated: readonly number[];
  readonly outdated: readonly { readonly index: number }[];
  readonly selection: readonly number[];
}

/** What the drawn tree tells the review. */
export interface Report {
  readonly open: (index: number) => void;
  readonly toggled: (files: readonly number[]) => void;
  readonly extended: (files: readonly number[], adding: boolean, from?: readonly number[]) => void;
  readonly folders: (folders: Folds) => void;
  readonly left: () => void;
  readonly passed: () => void;
  readonly escaped: () => void;
  readonly heading: (section: string) => void;
  readonly row: (index: number, section: string) => void;
  readonly folder: (files?: readonly number[]) => void;
  readonly sorted: (index: number, by: number) => void;
  readonly dropped: (files: readonly number[], section: string, before?: number) => void;
}

/** What the buttons on the heading of a section and on its files do. */
export const Action = Schema.Struct({
  section: Schema.String,
  heading: Schema.optionalKey(
    Schema.Struct({
      icon: Schema.Literals(['toDone', 'putBack']),
      name: Schema.String,
      detail: Schema.String,
    }),
  ),
  row: Schema.Struct({
    /** A path from the icons. */
    icon: Schema.String,
    name: Schema.String,
    keys: Schema.optionalKey(Schema.Array(Schema.String)),
  }),
  drop: Schema.Struct({
    /** Says where a dragged file goes. */
    label: Schema.String,
    icon: Schema.String,
    /** Whether the reader sorts the list by hand. */
    sorted: Schema.Boolean,
  }),
});

export type Action = typeof Action.Type;

/** Files under a heading of their own, in order. The tree leaves out one without any. */
export const Section = Schema.Struct({
  name: Schema.String,
  files: Schema.Array(Schema.Int),
  /** Lists the files by name, without their folders. */
  flat: Schema.Boolean,
  /** Whether it is closed until the reader opens it. */
  folded: Schema.Boolean,
  /** What the heading says instead of the number of files. */
  note: Schema.optionalKey(Schema.String),
});

export type Section = typeof Section.Type;

const lineCounts = { additions: Schema.Int, deletions: Schema.Int };

export const TreeFile = Schema.Struct({
  ...lineCounts,
  /** The counts without whitespace changes, when that hides something. */
  quiet: Schema.optionalKey(Schema.Struct(lineCounts)),
  path: Schema.String,
  /** The path as the list shows it, when that differs. */
  shownPath: Schema.optionalKey(Schema.String),
  group: Schema.String,
  status: Schema.String,
  kind: Schema.String,
  label: Schema.String,
});

export const props = {
  files: Schema.Array(TreeFile),
  /** How many times the review went to a file, and not only scrolled there. */
  moves: Schema.Int,
  /** Whether the tree shows. It goes to the current file each time it opens. */
  open: Schema.Boolean,
  grouped: Schema.Boolean,
  /** Whether the reader asks for some files. Every folder then opens to show its matches. */
  filtering: Schema.Boolean,
  sections: Schema.Array(Section),
  /** A listed file that the filter leaves out. */
  outside: Schema.UndefinedOr(Schema.Int),
  viewed: Schema.Array(Schema.Int),
  /** Which files changed after they were viewed. */
  changed: Schema.Array(Schema.Int),
  /** The files to review, and which of them the reader put off. */
  queue: Schema.Array(Schema.Struct({ index: Schema.Int, off: Schema.Boolean })),
  /** The files cleared without reading them, and which of them changed since. */
  cleared: Schema.Array(Schema.Struct({ index: Schema.Int, changed: Schema.Boolean })),
  /** Files with comments. */
  commented: Schema.Array(Schema.Int),
  actions: Schema.Array(Action),
  /** Which files are viewed in part, and how many changed lines are left. */
  parts: Schema.Array(Schema.Struct({ index: Schema.Int, left: Schema.Int })),
  hideWhitespace: Schema.Boolean,
  /** Files that show their whitespace changes anyway. */
  exposed: Schema.Array(Schema.Int),
  /** Which files to set apart, because the reader has not seen how they are now. */
  updated: Schema.Array(Schema.Int),
  /** Files that are different now, which only shows when the page asks for it. */
  outdated: Schema.Array(Schema.Struct({ index: Schema.Int })),
  /** The files that the reader selected. Without any, only the current file is marked. */
  selection: Schema.Array(Schema.Int),
  /** The current file. */
  selected: Schema.Int,
  /** What to do with every folder, once each time `sequence` changes. */
  fold: Schema.Struct({ closed: Schema.Boolean, sequence: Schema.Int }),
};

/** Whether some show as open, and some as closed. */
export const Folds = Schema.Struct({ open: Schema.Boolean, closed: Schema.Boolean });

export type Folds = typeof Folds.Type;

export const Props = Schema.Struct(props);

export type Files = typeof props.files.Type;

export const Messages = UiSchema.TaggedEnum({
  Selected: { index: Schema.Int },
  /** Add these files to the selection, or take them away. */
  ToggledFiles: { files: Schema.Array(Schema.Int) },
  /** Select up to these files. The keyboard says from where, and a click goes on from the last one. */
  ExtendedSelection: {
    files: Schema.Array(Schema.Int),
    from: Schema.optionalKey(Schema.Array(Schema.Int)),
    adding: Schema.Boolean,
  },
  ChangedFolders: { folders: Folds },
  /** The reader went up from the first row. */
  LeftTop: {},
  /** The reader is done in the list, so the keyboard goes on to the code. */
  PassedOn: {},
  /** The button on the heading of a section. */
  PickedHeading: { section: Schema.String },
  /** The button on a file. */
  PickedRow: { index: Schema.Int, section: Schema.String },
  SortedFile: { index: Schema.Int, by: Schema.Int },
  /** Files were put in a section, before another one or last. */
  Dropped: {
    files: Schema.Array(Schema.Int),
    section: Schema.String,
    before: Schema.optionalKey(Schema.Int),
  },
  /** The keyboard went to a folder, or on from it. A heading has no files. */
  FocusedFolder: { files: Schema.optionalKey(Schema.Array(Schema.Int)) },
  PressedEscape: {},
});
