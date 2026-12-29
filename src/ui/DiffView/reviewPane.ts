import type { CommentKey } from '../../core/choices/choices.ts';
import type { Part, ShownComment } from '../../core/review.ts';
import type { Whitespace } from './arranging/quietFiles.ts';
import type { Told } from './arranging/shownLines.ts';
import type { Asked } from './comments/about.ts';
import type { Attachments } from './comments/box.ts';
import type { Comments, Writing } from './comments/comments.ts';
import type { DiffComment as Comment } from './comments/lines.ts';
import type { States, Viewed } from './fileHeader/fileStates.ts';
import type { OldReaders } from './gaps/gaps.ts';
import type { KeptReview, SeenReview } from './kept/kept.ts';
import type { Choice } from './layout/codeLook.ts';
import type { Layout } from './layout/place.ts';
import type { blockKey } from './layout/reviewLayout.ts';
import type { Search } from './matchMarks.ts';
import type { Names, NameSpot } from './names/names.ts';
import type { Picked } from './partMarks/partMarks.ts';
import type { Aim } from './scroll/lineJump.ts';
import type { Read } from './selection/copiedText.ts';

type Key = ReturnType<typeof blockKey>;

/** Reads the pages of the review, and the files that it shows. */
export interface Readers extends OldReaders {
  readonly page: Read;
  readonly base: Read;
  readonly before: Read;
  readonly after: Read;
  readonly attachments: Attachments;
}

/** What the reviewer has viewed. */
interface Marked extends Viewed {
  /** The viewed files that stay open until the review goes on from them. */
  readonly finishing: readonly number[];
  readonly parts: readonly (typeof Part.Type)[];
}

/** What the review tells the rest of the page. */
export interface Reports {
  readonly active: (index: number) => void;
  /** Which files were on screen at the end, once the reader leaves it. */
  readonly passedEnd: (files: readonly number[]) => void;
  /** A change was reached, at a line or a removed line of a file, or at 0 when it has none. */
  readonly reached: (index: number, line: number, removed: boolean) => void;
  readonly closed: (indices: readonly number[]) => void;
  readonly shown: (now: ReadonlyMap<number, Told>) => void;
  readonly layout: (drawn: Layout) => void;
  readonly copying: (step: 'started' | 'failed') => void;
  /** There is something to copy, or no longer. */
  readonly offering: (available: boolean) => void;
  readonly turned: (index: number) => void;
  /** The review goes on from a viewed file, which only M takes back. */
  readonly skipped: (index: number) => void;
  /** Space found no change to mark at the place that a list led to. */
  readonly unchanged: () => void;
  /** There is no change after the last one (1), or before the first one (-1). */
  readonly passed: (index: number, direction: 1 | -1) => void;
  readonly escaped: () => void;
  /** Answers where the reader is, at a line of the new version of a file. */
  readonly located: (index: number, line: number) => void;
  readonly placed: (asked: readonly Asked[]) => void;
  /** The name that the reader asks about, or nothing when there is none where they are. */
  readonly named: (spot: NameSpot | undefined, wentOn: boolean) => void;
  /** The button for whitespace changes of a file was clicked. */
  readonly whitespace: (index: number) => void;
  /** Lines were marked, or their marks were taken away. */
  readonly lines: (picked: readonly Picked[], viewed: boolean, go: boolean) => void;
  /** The text of a comment changed. */
  readonly commented: (comment: Comment, before?: string) => void;
  /** A comment was deleted or emptied, with the text to bring back. */
  readonly uncommented: (comment: Comment, before: string) => void;
  /** The button that comments on the selected lines was pressed. */
  readonly pressedComment: () => void;
  /** The reader asks for a comment while a newer version is about to take over. */
  readonly putOff: (index?: number) => void;
}

/** What the review shows at first. */
export interface Opening extends Choice, Marked, Whitespace, States {
  readonly listed: readonly number[];
  readonly rendered: boolean;
  readonly comments: readonly (typeof ShownComment.Type)[];
  /** Whether it is beside another diff, so that only keys pressed inside it are for it. */
  readonly aside?: boolean;
  readonly commentKey: typeof CommentKey.Type;
  /** What to go on from, when this replaces an older version of the review. */
  readonly kept?: KeptReview;
  /** Whether the change that the reader was at stays the current one, and in place. */
  readonly holdsCurrent?: boolean;
}

/** What the rest of the page asks of the review. */
export interface ReviewPane {
  readonly visit: (index: number) => void;
  /** Opens a closed file. */
  readonly open: (index: number) => void;
  readonly pick: (index: number) => void;
  readonly turnFile: () => void;
  /** Does what Space does. */
  readonly part: () => void;
  /** Does what V does. */
  readonly toggleLines: () => void;
  /** Whether Space stays where it is, at a place that a list led to. */
  readonly stay: (stays: boolean) => void;
  readonly step: (direction: 1 | -1) => void;
  /** Puts the current match or the highlighted change in the middle of the screen. */
  readonly center: () => void;
  /** Scrolls half a page. The current change stays the same while a part of it is on screen. */
  readonly half: (direction: 1 | -1) => void;
  /** Goes to the end of the review (1) or its start (-1). */
  readonly toEnd: (direction: 1 | -1) => void;
  /** Goes to the first change of a file, or to its start when it has none. */
  readonly first: (index: number) => void;
  readonly last: (index: number) => void;
  /** Shows other files, in place of those that a filter left out. */
  readonly arrange: (next: readonly number[], leftFor: readonly number[]) => void;
  /** Keeps the places of only these files that a filter left out. */
  readonly forgetLeft: (leftFor: readonly number[]) => void;
  readonly choose: (next: Choice) => void;
  /** Saves comments with another key from now on. */
  readonly saveWith: (next: typeof CommentKey.Type) => void;
  /** Shows each file with or without its whitespace changes. */
  readonly hide: (next: Whitespace) => void;
  /** Says in the headers which files are out of date, and which came with the last load. */
  readonly sayStates: (next: States) => void;
  readonly toggle: (index: number) => void;
  /** Shows all code of a file, or hides the unchanged code again. */
  readonly turnWhole: (index: number) => void;
  /** Turns a file between its source and its preview. */
  readonly turnView: (index: number) => void;
  readonly foldAll: (closed: boolean) => void;
  readonly mark: (next: Marked) => void;
  readonly search: (next: Search | undefined) => void;
  /** Goes to the current match, and opens its file. */
  readonly match: () => void;
  /** Goes to a line of a file, or to the code closest to it, and opens the file. */
  readonly line: (index: number, line: Aim) => void;
  /** Remembers what is at the top, for `goBack`. */
  readonly remember: () => void;
  readonly goBack: () => void;
  readonly copy: () => void;
  /** Asks where the reader is, in one file, or anywhere for -1. */
  readonly locate: (index: number) => void;
  /** Asks for what is selected, or else the current change, to copy it with its place. */
  readonly copyPlace: () => void;
  readonly fallbackFile: () => number | undefined;
  readonly fileComment: (index: number) => void;
  readonly showNote: (index: number, id: string) => void;
  /** Starts a comment on these lines, or on what is selected, or on the current change. */

  readonly comment: (asked?: Asked) => void;
  /** Says what a comment would be about now. */
  readonly subject: () => Promise<Asked | undefined>;
  /** Remembers where the reader is, to tell later whether they are still there. */
  readonly holdPlace: () => () => boolean;
  readonly names: Pick<Names, 'ask' | 'mark' | 'follow' | 'forget'>;
  readonly showComments: Comments['set'];
  /** Says what is in the boxes of the comments, for a newer version to go on with. */
  readonly writing: Comments['writing'];
  /** Ends once no file is on its way to a comment, and is nothing when none is. */
  readonly attaching: () => Promise<unknown> | undefined;
  /** Reads the page of a comment, so that it can take the cursor at once. The closest come first. */
  readonly findPage: (id: string, part: number) => Promise<Key | undefined>;
  readonly write: (older: Writing, page?: Key) => void;
  /** Says where the reader is and what they opened. */
  readonly keep: (holdsCurrent: boolean) => SeenReview;
  /** Waits until the code at the kept place is drawn, unless that takes too long. */
  readonly ready: () => Promise<void>;
  /** Waits a moment for the first code to be drawn. */
  readonly drawn: () => Promise<void>;
  /** Puts this version on screen after it was held back. */
  readonly show: () => void;
  readonly close: () => void;
}
