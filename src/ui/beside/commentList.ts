import type { Html } from 'effect/ui/html';

import { nameAttachments } from '../../core/attachments/attachments.ts';
import { showHidden } from '../../core/hiddenCharacters.ts';
import type { ShownComment } from '../../core/review.ts';
import { button, plainButton } from '../../kit/controls/button.ts';
import { drawIcon } from '../../kit/icons/iconElement.ts';
import { icons } from '../../kit/icons/icons.ts';
import { tip } from '../../kit/overlays/Tooltip.ts';
import { describeLines } from '../DiffView/comments/lines.ts';

type Comment = typeof ShownComment.Type;

interface Subject {
  /** The path of its file, or what else it is about. */
  readonly whole: string;
  /** Gives way first when there is little room. */
  readonly name: string;
  readonly detail: string;
}

const subjectOf = (
  comment: Comment,
  files: readonly { readonly path: string }[],
  absence: string,
): Subject => {
  if (comment.kind === 'review') {
    return { whole: 'Whole review', name: 'Whole review', detail: '' };
  }

  const file = files[comment.index];
  const path = showHidden(file?.path ?? comment.path ?? 'Unknown file');
  const part = comment.kind === 'file' ? 'whole file' : describeLines(comment).toLowerCase();
  const gone = file ? '' : ', ' + absence;

  return {
    whole: path,
    name: path.slice(path.lastIndexOf('/') + 1),
    detail: ', ' + part + gone,
  };
};

/** Every comment, one of which is chosen. */
export const commentList = <M>(
  h: Html.H<M>,
  {
    comments,
    files,
    absence,
    chosen,
    picked,
    opened,
    removed,
  }: {
    readonly comments: readonly Comment[];
    readonly files: readonly { readonly path: string }[];
    /** Says why a comment has no file in the diff. */
    readonly absence: string;
    readonly chosen: string | undefined;
    readonly picked: (id: string) => M;
    /** The reader wants to see it in the diff. */
    readonly opened: (id: string) => M;
    readonly removed: (id: string) => M;
  },
): Html.Element<M, never, Html.Events, HTMLElement, 'nav'> => {
  const drawComment = (comment: Comment) => {
    const { id } = comment;
    const text = nameAttachments(comment.text);
    const { whole, name, detail } = subjectOf(comment, files, absence);
    const isInDiff = comment.kind === 'lines' && files[comment.index] !== undefined;
    const isChosen = id === chosen;
    const current = isChosen ? 'true' : undefined;
    const stop = isChosen ? '0' : '-1';

    const row = plainButton(h, 'row')
      .class('besideComment')
      .on('click', opened(id))
      .on('focus', picked(id))
      .attr('aria-current', current)
      .attr('aria-label', text + ', ' + whole + detail)
      .attr('tabindex', stop)
      .children(
        h.span
          .class('besidePlace')
          .children(
            h.span.class('besideName').children(name),
            h.span.class('besideLines').children(detail),
          ),
        h.span.class('besideText').children(text),
      );

    // The diff has the button for the others.
    const remove = isInDiff
      ? null
      : button(h, 'icon', removed(id))
          .class('besideRemove')
          .attr('aria-label', 'Delete comment')
          .attrs(tip('Delete comment'))
          .children(drawIcon(h, icons.trash));

    return h.div.key(id).class('besideRow').children(row, remove);
  };

  const rows = comments.map(drawComment);

  return h.nav.class('besideList').attr('aria-label', 'Comments').children(rows);
};
