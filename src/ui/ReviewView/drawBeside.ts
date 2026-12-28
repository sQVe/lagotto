import { Mount } from 'effect/ui';
import type { Html } from 'effect/ui/html';

import { button } from '../../kit/controls/button.ts';
import { drawIcon } from '../../kit/icons/iconElement.ts';
import { icons } from '../../kit/icons/icons.ts';
import { tip } from '../../kit/overlays/Tooltip.ts';
import { plural } from '../../kit/plural.ts';
import { chosenComment, listComments, placeBehind, shareOf, stepBehind } from '../beside/beside.ts';
import { commentList } from '../beside/commentList.ts';
import { describeAbsence } from '../beside/commentText.ts';
import { DividePanes, PaneKeys } from '../beside/paneKeys.ts';
import { commands, commentsName, keysOf } from '../commands.ts';
import { DiffView } from '../DiffView/DiffView.ts';
import type { Pages } from '../DiffView/pageReaders.ts';
import { ReviewMessage } from './definition.ts';
import type { Message, Ready } from './definition.ts';
import { outdatedFiles } from './drawing.ts';
import { drawSearch } from './drawSearch.ts';
import { nameIn } from './names/answers.ts';
import { drawNames } from './names/drawNames.ts';
import { shownName } from './updates/naming.ts';

type H = Html.H<Message>;

type Drawn<E extends HTMLElement, Tag extends string> = Html.Element<
  Message,
  never,
  Html.Events,
  E,
  Tag
>;

const drawFile = (h: H, model: Ready) => {
  const { beside, choices, review } = model;
  const { place, target } = beside;

  if (place.kind !== 'file') {
    return null;
  }

  const { index } = place;
  const { wrap, font, textSize, tabWidth, commentKey, hideWhitespace, rendered } = choices;

  return DiffView(h, {
    // Another file is another diff, which starts where the reader left it.
    key: 'beside ' + (review.files[index]?.path ?? ''),
    onEmit: {
      Scrolled: () => undefined,
      StoppedAt: () => undefined,
      PassedEnd: () => undefined,
      ReachedChange: () => undefined,
      ChangedClosed: () => undefined,
      ChangedShown: ({ files }) => {
        const file = files.find((one) => one.index === index);

        return file && ReviewMessage.ChangedShownBeside({ file });
      },
      ChangedLayout: () => undefined,
      StartedCopy: () => ReviewMessage.CompletedNotice(),
      FailedCopy: () => ReviewMessage.FailedCopy(),
      OfferedCopy: () => undefined,
      ToggledWhitespace: (turned) => ReviewMessage.ToggledWhitespace({ index: turned.index }),
      TurnedFile: (turned) => ReviewMessage.ToggledViewed({ index: turned.index, aside: true }),
      SkippedFile: () => undefined,
      FoundNoChange: () => undefined,
      PassedChanges: () => undefined,
      PressedEscape: () => ReviewMessage.ClosedBeside(),
      FoundPlaces: (found) => ReviewMessage.FoundPlaces({ ...found, by: 'beside' }),
      LocatedLine: (located) =>
        ReviewMessage.LocatedBeside({ index: located.index, line: located.line }),
      AskedName: ({ at, wentOn }) =>
        ReviewMessage.AskedName({ at: nameIn(review.files, at), wentOn }),
      // The main diff stays where the reader is.
      MarkedLines: ({ picked, viewed }) =>
        ReviewMessage.MarkedLines({ picked, viewed, go: false, aside: true }),
      PressedComment: () => ReviewMessage.PressedCommentBeside(),
      ChangedComment: ReviewMessage.ChangedComment,
      DroppedComment: ReviewMessage.DroppedComment,
    },
    props: {
      version: model.version,
      files: review.files,
      listed: [index],
      viewed: model.viewed,
      // The area keeps its own file open for a moment by itself.
      finishing: [],
      parts: model.parts,
      changed: model.changed,
      cleared: model.cleared,
      comments: model.comments,
      newer: outdatedFiles(model),
      updated: model.updated,
      rendered,
      // The area is seldom wide enough for the two columns that the reader wants in the diff.
      layout: 'automatic',
      wrap,
      font,
      textSize,
      tabWidth,
      commentKey,
      hideWhitespace,
      exposed: model.exposed,
      aside: true,
      act: beside.act,
      target,
      sequence: beside.sequence,
    },
    fallback: () => h.p.class('notice').children('Cannot display changes.'),
  });
};

/** A file that the review leaves alone, which is only there to read. */
const drawUnchanged = (h: H, model: Ready) => {
  const { beside, choices } = model;
  const { place, named, lines } = beside;

  if (place.kind !== 'unchanged') {
    return null;
  }

  const read = model.unchanged.find(({ path }) => path === place.path);
  const { wrap, font, textSize, tabWidth, commentKey } = choices;

  if (!read?.file) {
    const name = place.path.slice(place.path.lastIndexOf('/') + 1);

    return h.div
      .key('unread')
      .class('besideTop')
      .children(
        h.h2.class('besideHeading').children(name),
        h.p
          .class('textStatus')
          .attr('role', 'status')
          .children(read?.problem ?? 'Reading…'),
      );
  }

  return DiffView(h, {
    // Another file is another diff, which starts at its top.
    key: 'beside ' + place.path,
    onEmit: {
      Scrolled: () => undefined,
      StoppedAt: () => undefined,
      PassedEnd: () => undefined,
      ReachedChange: () => undefined,
      ChangedClosed: () => undefined,
      ChangedShown: () => undefined,
      ChangedLayout: () => undefined,
      StartedCopy: () => ReviewMessage.CompletedNotice(),
      FailedCopy: () => ReviewMessage.FailedCopy(),
      OfferedCopy: () => undefined,
      ToggledWhitespace: () => undefined,
      TurnedFile: () => ReviewMessage.FoundNoChange(),
      SkippedFile: () => ReviewMessage.FoundNoChange(),
      FoundNoChange: () => ReviewMessage.FoundNoChange(),
      PassedChanges: () => undefined,
      PressedEscape: () => ReviewMessage.ClosedBeside(),
      FoundPlaces: (found) =>
        ReviewMessage.FoundPlaces({ ...found, by: 'beside', path: place.path }),
      LocatedLine: () => undefined,
      AskedName: ({ at, wentOn }) => ReviewMessage.AskedName({ at: nameIn([place], at), wentOn }),
      MarkedLines: () => undefined,
      PressedComment: () => undefined,
      ChangedComment: () => undefined,
      DroppedComment: () => undefined,
    },
    props: {
      version: read.version,
      files: [read.file],
      listed: [0],
      viewed: [],
      finishing: [],
      parts: [],
      changed: [],
      cleared: [],
      comments: [],
      newer: [],
      updated: [],
      rendered: false,
      layout: 'unified',
      wrap,
      font,
      textSize,
      tabWidth,
      commentKey,
      hideWhitespace: false,
      exposed: [],
      aside: true,
      ...(named && { named, line: named }),
      ...(lines && { line: lines }),
      act: beside.act,
      target: beside.target,
      sequence: beside.sequence,
      stays: true,
    },
    fallback: () => h.p.class('notice').children('Cannot display this file.'),
  });
};

const drawComments = (h: H, model: Ready) => {
  const { beside, comments, order, review } = model;

  if (beside.place.kind !== 'comments') {
    return null;
  }

  const { editing } = beside.place;
  const listed = listComments(comments, order).filter(({ id }) => id !== editing);
  const editor = editing === undefined ? null : h.div.key(editing).class('reviewEditor');

  const list = commentList(h, {
    comments: listed,
    files: review.files,
    absence: describeAbsence(review),
    chosen: chosenComment(beside, listed)?.id,
    picked: (id) => ReviewMessage.ChoseComment({ id }),
    opened: (id) => ReviewMessage.ClickedComment({ id }),
    removed: (id) => ReviewMessage.RemovedComment({ id }),
  });

  const menuKey = keysOf(commands.menu).join('+');

  const howToStart = model.choices.letters
    ? 'Press C here to comment on the whole review, Shift+C in the diff for a file, or C at a change.'
    : `Comment on the whole review, a file or a change from ${menuKey}.`;

  const empty = h.p.class('besideEmpty').children(howToStart);

  const content = comments.length === 0 && !editor ? empty : list;
  const title = comments.length === 0 ? 'No comments' : plural(comments.length, 'comment');

  return h.div
    .key('comments')
    .class('besideTop')
    .children(h.h2.class('besideHeading').children(title), editor, content);
};

/** What the reader can do with everything that the area shows. */
const drawBesideButtons = (h: H, model: Ready): Drawn<HTMLDivElement, 'div'> => {
  const { beside, comments } = model;
  const { place, copied } = beside;
  const isListing = place.kind === 'comments';
  const count = comments.length;

  const add = isListing
    ? button(h, 'icon', ReviewMessage.RequestedReviewComment())
        .key('reviewComment')
        .attr('aria-label', commands.reviewComment.name)
        .attrs(tip(commands.reviewComment.name, undefined, keysOf(commands.reviewComment)))
        .children(drawIcon(h, icons.comment))
    : null;

  const copyTip = copied ? 'Copied ' + plural(count, 'comment') : commands.copyComments.name;
  const copyIcon = copied ? icons.check : icons.copy;

  const copy =
    isListing && count > 0
      ? button(h, 'icon', ReviewMessage.PressedCopyComments())
          .key('copy')
          .attr('aria-label', commands.copyComments.name)
          .attrs(tip(copyTip, undefined, keysOf(commands.copyComments)))
          .children(drawIcon(h, copyIcon))
      : null;

  const close = button(h, 'icon', ReviewMessage.ClosedBeside())
    .key('close')
    .attr('aria-label', 'Close')
    .attrs(tip('Close', undefined, keysOf(commands.beside)))
    .children(drawIcon(h, icons.clear));

  return h.div.class('besideButtons').children(add, copy, close);
};

/** Shows or hides every comment. They belong to the review, so this is beside its name. */
export const commentsButton = (
  h: H,
  { beside, comments }: Ready,
): Drawn<HTMLButtonElement, 'button'> => {
  const isListing = beside.open && beside.place.kind === 'comments';
  const pressed = isListing ? 'true' : 'false';
  const message = isListing ? ReviewMessage.ClosedBeside() : ReviewMessage.ShowedComments();
  const shownCount = comments.length > 0 ? String(comments.length) : null;

  return button(h, 'icon', message)
    .class('commentsButton')
    .attr('aria-label', commentsName + ', ' + plural(comments.length, 'comment'))
    .attr('aria-pressed', pressed)
    .attrs(tip(commentsName))
    .children(drawIcon(h, icons.comments), shownCount);
};

/** Gives the area its column. */
export const besideMark = ({ beside }: Ready): '' | undefined => (beside.open ? '' : undefined);

/** Names what the area showed before this, if there is any. */
const nameBack = ({ beside, review, names }: Ready) => {
  const behind = placeBehind(beside);

  if (!behind) {
    return undefined;
  }

  if (behind.kind === 'names') {
    const answer = names.find(({ by }) => by === behind.by);

    return 'Back to ' + (answer?.state === 'found' ? answer.found.name : 'definition and uses');
  }

  if (behind.kind === 'comments' || behind.kind === 'search') {
    return 'Back to ' + behind.kind;
  }

  const isUnchanged = behind.kind === 'unchanged';
  const path = isUnchanged ? behind.path : (review.files[behind.index]?.path ?? '');

  return 'Back to ' + path.slice(path.lastIndexOf('/') + 1);
};

const drawList = (h: H, model: Ready) => {
  const { kind } = model.beside.place;

  if (kind === 'search') {
    return drawSearch(h, model);
  }

  return kind === 'names' ? drawNames(h, model) : drawComments(h, model);
};

/** Marks the area while what the reader asked for is still to come. */
const loadingMark = (model: Ready): '' | undefined => {
  const { place } = model.beside;

  if (place.kind === 'names') {
    const state = shownName(model)?.state ?? 'asked';

    return state === 'asked' ? '' : undefined;
  }

  if (place.kind !== 'unchanged') {
    return undefined;
  }

  const read = model.unchanged.find(({ path }) => path === place.path);

  return read?.file || read?.problem !== undefined ? undefined : '';
};

/** What the reader opened beside the diff. */
export const drawBeside = (
  h: H,
  model: Ready,
): Html.Element<Message, Pages, Html.Events, HTMLElement, 'aside'> | null => {
  const { open, place } = model.beside;
  const share = shareOf(model.beside);

  if (!open) {
    return null;
  }

  const index = place.kind === 'file' ? place.index : 0;
  const backName = nameBack(model);
  const listing = place.kind === 'comments' ? '' : undefined;
  const hasBack = backName === undefined ? undefined : '';
  // The key undoes a step in the diff first.
  const isStep = stepBehind(model.beside) !== undefined || model.beside.ends > 0;
  const backKeys = isStep ? undefined : ['Backspace'];

  const keys = PaneKeys({}).pipe(
    Mount.map((pressed) => {
      const messages = {
        reviewComment: ReviewMessage.RequestedReviewComment(),
        closed: ReviewMessage.ClosedBeside(),
        back: ReviewMessage.WentBack(),
        shown: ReviewMessage.PressedShowInDiff(),
        whole: ReviewMessage.TurnedWholeBeside({ index }),
        named: ReviewMessage.PressedNameBeside(),
        copied: ReviewMessage.PressedCopyPlaceBeside(),
        next: ReviewMessage.SteppedBeside({ direction: 1 }),
        previous: ReviewMessage.SteppedBeside({ direction: -1 }),
        halfDown: ReviewMessage.PressedHalfBeside({ direction: 1 }),
        halfUp: ReviewMessage.PressedHalfBeside({ direction: -1 }),
        start: ReviewMessage.WentToEndBeside({ direction: -1 }),
        end: ReviewMessage.WentToEndBeside({ direction: 1 }),
      };

      return messages[pressed];
    }),
  );

  const dividing = DividePanes({ share }).pipe(
    Mount.map((next) => ReviewMessage.SetShare({ share: next })),
  );

  const goBack =
    backName === undefined
      ? null
      : button(h, 'icon', ReviewMessage.ReturnedBeside())
          .key('back')
          .class('besideBack')
          .attr('aria-label', backName)
          .attrs(tip(backName, undefined, backKeys))
          .children(drawIcon(h, icons.back));

  return h.aside
    .key('beside')
    .class('beside')
    .attr('aria-label', 'Beside the diff')
    .attr('data-loading', loadingMark(model))
    .attr('data-aside', '')
    .attr('data-comments', listing)
    .attr('data-back', hasBack)
    .attr('tabindex', '-1')
    .onMount(keys)
    .children(
      h.div
        .key('edge')
        .class('resizer', 'besideEdge')
        // Keeps the focus where it is. The area around the edge would take it.
        .on('mousedown', () => undefined, { preventDefault: 'always' })
        .onMount(dividing),
      goBack,
      drawList(h, model),
      drawFile(h, model),
      drawUnchanged(h, model),
      drawBesideButtons(h, model),
    );
};
