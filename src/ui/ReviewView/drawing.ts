import type { Html } from 'effect/ui/html';

import type { FoundChanges } from '../../core/review.ts';
import { button } from '../../kit/controls/button.ts';
import { drawIcon } from '../../kit/icons/iconElement.ts';
import { icons } from '../../kit/icons/icons.ts';
import { keyHints } from '../../kit/keyboard/keyHints.ts';
import { tip } from '../../kit/overlays/Tooltip.ts';
import { plural } from '../../kit/plural.ts';
import { commands, keysOf } from '../commands.ts';
import { drawDeleted } from '../comments.ts';
import { describeHidden, describeOutside } from '../hiding.ts';
import { countMatching, describeSearch, isSearching } from '../narrowing.ts';
import { clearNames } from '../queue.ts';
import { loadButton } from '../reload/loadButton.ts';
import { findListed } from '../switcher.ts';
import { doneIn, describeViewed } from '../viewed.ts';
import { describeProblem } from './choicesProblem.ts';
import { ReviewMessage } from './definition.ts';
import type { Message, Ready } from './definition.ts';
import { statusNames } from './opening.ts';
import { describePause, pauseIn } from './pausing.ts';
import { nextFolder } from './versions/loading.ts';

type H = Html.H<Message>;

type Drawn<E extends HTMLElement, Tag extends string> = Html.Element<
  Message,
  never,
  Html.Events,
  E,
  Tag
>;

const upToDate: FoundChanges['files'] = [];

/** Another branch is another review, so its files are not newer ones of these. */
export const outdatedFiles = ({ newer }: Pick<Ready, 'newer'>): FoundChanges['files'] =>
  newer === undefined || newer.branch !== undefined ? upToDate : newer.files;

export const turnSidebar = (open: boolean): Message =>
  ReviewMessage.PickedChoices({ changes: { sidebar: open } });

export const drawAlerts = (
  h: H,
  {
    problem,
    choicesProblem,
    settingsProblem,
    fileProblem,
    marksProblem,
    commentsProblem,
    justDeleted,
    searchProblem,
    editorProblem,
    loadProblem,
    sinceProblem,
    gone,
    baseNotice,
    copyFailed,
  }: Ready,
): Drawn<HTMLDivElement, 'div'> => {
  const drawProblem = (text: string | undefined, close: typeof ReviewMessage.Type) =>
    text === undefined
      ? null
      : h.div
          .class('alert')
          .children(
            h.p.attr('role', 'alert').children(text),
            button(h, 'small', close).children('Close'),
          );

  const wrongChoices = describeProblem({ problem, choicesProblem, settingsProblem });
  const wrong = drawProblem(wrongChoices, ReviewMessage.ClosedProblem());
  const wrongFile = drawProblem(fileProblem, ReviewMessage.ClosedFileProblem());
  const wrongMarks = drawProblem(marksProblem, ReviewMessage.ClosedMarksProblem());
  const wrongComments = drawProblem(commentsProblem, ReviewMessage.ClosedCommentsProblem());
  const wrongSearch = drawProblem(searchProblem, ReviewMessage.ClosedSearchProblem());

  const wrongEditor = drawProblem(editorProblem, ReviewMessage.ClosedEditorProblem());

  const failedLoad = drawProblem(loadProblem, ReviewMessage.ClosedLoadProblem());

  const unkept = drawProblem(sinceProblem, ReviewMessage.ClosedSinceProblem());

  const goneFile = gone === undefined ? null : h.p.class('alert', 'calm').children(gone);

  const otherBase =
    baseNotice === undefined
      ? null
      : h.div
          .class('alert', 'calm')
          .children(
            h.p.attr('role', 'status').children(baseNotice),
            button(h, 'small', ReviewMessage.ClosedBaseNotice()).children('Close'),
          );

  const copyFailure = copyFailed
    ? h.p.class('alert').attr('role', 'alert').children('Could not copy')
    : null;

  const deleted = drawDeleted(h, justDeleted, {
    undo: ReviewMessage.PressedUndoDelete(),
    close: ReviewMessage.ClosedDeleted(),
  });

  const saving = [wrong, wrongFile, wrongMarks, wrongComments];
  const problems = [...saving, wrongSearch, wrongEditor, failedLoad, unkept];

  return h.div.class('alerts').children(...problems, deleted, copyFailure, otherBase, goneFile);
};

export const isNarrowed = (model: Ready): boolean =>
  isSearching(model) || model.hidden.length > 0 || model.selection.length > 0;

/** The files to go to without leaving a search or the filter. */
export const offered = ({
  selection,
  rows,
  matching,
}: Pick<Ready, 'selection' | 'rows' | 'matching'>): readonly number[] =>
  selection.length > 0 ? rows : matching;

/** Shows more files. The selection goes first, because the filter can be saved. */
export const showAll = ({ selection }: Pick<Ready, 'selection'>): Message =>
  selection.length > 0 ? ReviewMessage.ClearedSelection() : ReviewMessage.ClickedShowAll();

/** Looks like the selected rows, so that the two read as one thing. */
export const drawSelection = (
  h: H,
  { selection, query, visiting }: Pick<Ready, 'selection' | 'query' | 'visiting'>,
): Drawn<HTMLDivElement, 'div'> | null => {
  if (selection.length === 0 && visiting === undefined) {
    return null;
  }

  // During a search, Escape clears that first.
  const keys = query === '' ? ['Esc'] : undefined;
  const isVisit = visiting !== undefined;
  const name = isVisit ? 'Back to the review' : 'Clear selection';

  const words = isVisit
    ? 'Showing 1 file from Done'
    : plural(selection.length, 'file') + ' selected';

  return h.div.class('selectionBar').children(
    words,
    button(h, 'clear', ReviewMessage.ClickedClearSelection())
      .attr('aria-label', name)
      .attrs(tip(name, undefined, keys))
      .children(drawIcon(h, icons.clear)),
  );
};

/** Hidden files come before the progress, so that no file is missing without a word. */
export const drawListState = (h: H, model: Ready): Drawn<HTMLDivElement, 'div'> => {
  const total = model.review.files.length;
  const hidden = model.hidden.length;
  const viewed = model.viewed.length;
  const cleared = doneIn(model).size - viewed;
  const searching = isSearching(model) ? '' : undefined;

  const details = describeHidden(hidden, total, model.hiddenBy);
  const showsHidden = { says: `Show ${hidden} hidden`, tip: tip(details) };
  const endsSearch = { says: 'Show all', tip: tip('Show all and clear the search', details) };
  const show = isSearching(model) ? endsSearch : showsHidden;

  const showHidden = button(h, 'small', ReviewMessage.ClickedShowAll())
    .attrs(show.tip)
    .children(show.says);

  const progress =
    total === 0 || isSearching(model)
      ? null
      : h.p.children(describeViewed({ viewed, cleared }, total));

  const shown = hidden > 0 ? showHidden : progress;

  return h.div
    .class('listState')
    .attr('data-searching', searching)
    .children(
      h.p.class('filesCount').attr('role', 'status').children(describeSearch(model).status),
      shown,
    );
};

export const describeCleared = ({ length }: readonly number[]): string =>
  plural(length, 'file') + ' cleared';

export const drawUndo = (
  h: H,
  { undoable }: Pick<Ready, 'undoable'>,
): Drawn<HTMLDivElement, 'div'> | null => {
  if (undoable.length === 0) {
    return null;
  }

  const undo = button(h, 'small', ReviewMessage.PickedUndo())
    .attr('aria-label', clearNames.undo)
    .children('Undo');

  return h.div
    .class('justCleared')
    .children(h.p.class('filesHidden').children(describeCleared(undoable), undo));
};

/**
 * What the closed sidebar cannot say. A repository must not hide a file in silence, and clearing from
 * the command menu can be undone here.
 */
export const drawHiddenBelow = (h: H, model: Ready): Drawn<HTMLElement, 'footer'> | null => {
  const isHiding = describeOutside(model.hiddenBy) !== undefined;

  const isUseful = isHiding || model.undoable.length > 0;

  const hidden = isHiding
    ? h.p
        .class('filesHidden')
        .children(
          describeHidden(model.hidden.length, model.review.files.length, model.hiddenBy),
          button(h, 'small', ReviewMessage.ClickedShowAll()).children('Show all'),
        )
    : null;

  return model.choices.sidebar || !isUseful
    ? null
    : h.footer.class('hiddenBelow').children(hidden, drawUndo(h, model));
};

/** Says that a list ends here. A screen reader hears it with the changes that it reaches. */
export const drawPause = (h: H, model: Ready): Drawn<HTMLParagraphElement, 'p'> | null => {
  const paused = pauseIn(model);

  if (!paused) {
    return null;
  }

  const { place, next, keys } = describePause(paused);

  return h.p
    .class('listEnd')
    .attr('aria-hidden', 'true')
    .children(h.strong(place), keyHints(h, keys), 'again for ' + next);
};

export const drawHeading = (
  h: H,
  { review, selected, listed }: Pick<Ready, 'review' | 'selected' | 'listed'>,
): Drawn<HTMLHeadingElement, 'h2'> | null => {
  const file = review.files[selected];

  if (!file || listed.length === 0) {
    return null;
  }

  const status = statusNames[file.status] ?? file.status;

  return h.h2.class('detailHeading').children((file.shownPath ?? file.path) + ', ' + status);
};

export const drawNoMatches = (h: H, model: Ready): Drawn<HTMLDivElement, 'div'> | null => {
  const { query, listed, selection } = model;
  const isSelecting = selection.length > 0;
  // A search leaves the selected files alone.
  const isFilter = isSelecting || !isSearching(model);

  if (listed.length > 0) {
    return null;
  }

  if (isFilter && isSelecting) {
    const all = ReviewMessage.ClickedClearSelection();
    const showEvery = button(h, 'small', all).children('Show all files');

    return h.div.class('notice', 'noMatches').children('Every selected file is hidden.', showEvery);
  }

  if (isFilter) {
    const text = countMatching(model) > 0 ? 'Nothing left to view.' : 'Every file is hidden.';
    const showEvery = button(h, 'small', ReviewMessage.ClickedShowAll()).children('Show all files');

    const action = model.hidden.length > 0 ? showEvery : null;

    return h.div.class('notice', 'noMatches').children(text, action);
  }

  const clear =
    query === ''
      ? null
      : button(h, 'small', ReviewMessage.ClearedSearch()).children('Clear search');

  return h.div.class('notice', 'noMatches').children('No files match.', clear);
};

const shortCommit = 7;

/** What to know about the base, which has a small icon beside its name. */
const describeNote = ({ base, defaultBase, baseNote }: Ready['review']) => {
  if (!baseNote) {
    return undefined;
  }

  if (baseNote.kind === 'suggested') {
    const text = 'Built on ' + baseNote.name + ', so its changes show too';

    return { icon: icons.layers, text };
  }

  if (baseNote.kind === 'mixed') {
    return { icon: icons.info, text: 'Also shows changes merged in from ' + (defaultBase ?? base) };
  }

  const { commit, isGone } = baseNote;
  const happened = isGone ? 'Deleted' : 'Rewritten';
  const text = happened + ', so this uses its old commit ' + commit.slice(0, shortCommit);

  return { icon: icons.history, text };
};

/** The base that is loading. One that waits for a new try is not. */
const readPick = ({ load }: Ready) => (load.step === 'none' ? undefined : load.base);

/** The base, or the one that was picked while the review still shows the old one. */
const describeBase = (model: Ready) => {
  const { review } = model;
  const { base, defaultBase } = review;
  const pick = readPick(model);

  if (!pick) {
    const note = describeNote(review);

    return { against: 'against ' + base, about: note?.text ?? base, note };
  }

  const about = pick.name ?? defaultBase ?? base;

  return { against: 'comparing with ' + about + '…', about };
};

/** Names the branch that takes the place of this one once it is loaded. */
const describeOpening = (model: Ready) => {
  const folder = nextFolder(model);

  if (folder === undefined) {
    return undefined;
  }

  return 'opening ' + (findListed(model.switcher, folder)?.name ?? 'another branch') + '…';
};

/** What the review is compared with, and beside it what changed since an earlier load. */
export const drawBase = (
  h: H,
  model: Ready,
  since: Drawn<HTMLButtonElement, 'button'> | null,
): Drawn<HTMLParagraphElement, 'p'> => {
  const { newer } = model;
  const line = h.p.class('baseLine');
  const isPicked = readPick(model) !== undefined;
  const between = h.span.class('between').attr('aria-hidden', 'true').children('·');
  const beside = since && !isPicked ? [between, since] : [];

  const opening = describeOpening(model);

  if (opening !== undefined) {
    return line.class('base').children(opening);
  }

  if (newer?.branch !== undefined && !isPicked) {
    const elsewhere = h.span
      .class('base')
      .attr('data-outdated', '')
      .attrs(tip(newer.branch, 'Checked out now'))
      .children('now on ' + newer.branch);

    return line.children(elsewhere, ...beside);
  }

  const { name } = commands.base;
  const { against, about, note } = describeBase(model);
  const label = [against, name, ...(note ? [note.text] : [])].join(', ');

  const icon = note ? drawIcon(h, note.icon).class('baseNote') : null;

  // Both have to fit in one line, so that the list below stays where it is.
  const words = beside.length > 0 ? model.review.base : against;

  const pick = button(h, 'link', ReviewMessage.RequestedBases())
    .class('base')
    .attr('aria-label', label)
    .attr('aria-haspopup', 'dialog')
    .attrs(tip(name, about, keysOf(commands.base)))
    .children(h.span.class('baseName').children(words), icon);

  return line.children(pick, ...beside);
};

export const describeEmpty = ({ base, defaultBase }: Ready['review']): string =>
  'No changes since ' + (defaultBase === undefined ? 'the merge base' : base) + '.';

/** Without the sidebar, says that the diff is not with the default branch. */
export const drawOtherBase = (
  h: H,
  { review, choices }: Ready,
): Drawn<HTMLButtonElement, 'button'> | null => {
  if (review.defaultBase === undefined || choices.sidebar) {
    return null;
  }

  const { name } = commands.base;
  const against = 'against ' + review.base;
  const note = describeNote(review)?.text;
  const label = [against, name, ...(note === undefined ? [] : [note])].join(', ');

  return button(h, 'icon', ReviewMessage.RequestedBases())
    .class('otherBase')
    .attr('aria-label', label)
    .attr('aria-haspopup', 'dialog')
    .attrs(tip(against, note ?? name, keysOf(commands.base)))
    .children(drawIcon(h, icons.branch));
};

/** The button that loads newer changes, in the sidebar or without it. */
export const drawLoad = (
  h: H,
  { newer, load, choices }: Ready,
): {
  mark?: string;
  inSidebar?: Drawn<HTMLButtonElement, 'button'>;
  alone?: Drawn<HTMLButtonElement, 'button'>;
} => {
  if (!newer) {
    return {};
  }

  const isLoading = load.step !== 'none' && load.view === 'newest';
  const drawn = loadButton(h, { newer, isLoading, pressed: ReviewMessage.ClickedLoad() });

  return choices.sidebar ? { mark: '', inSidebar: drawn } : { mark: '', alone: drawn };
};
