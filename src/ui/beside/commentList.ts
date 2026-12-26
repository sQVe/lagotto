import type { Html } from 'effect/ui/html';

import { nameAttachments } from '../../core/attachments/attachments.ts';
import type { ShownComment } from '../../core/review.ts';
import { button, plainButton } from '../../kit/controls/button.ts';
import { drawIcon } from '../../kit/icons/iconElement.ts';
import { icons } from '../../kit/icons/icons.ts';
import { tip } from '../../kit/overlays/Tooltip.ts';
import { describeLines } from '../DiffView/comments/lines.ts';

type Comment = typeof ShownComment.Type;

/** Every comment, one of which is chosen. */
export const commentList = <M>(
  h: Html.H<M>,
  {
    comments,
    files,
    chosen,
    picked,
    opened,
    removed,
  }: {
    readonly comments: readonly Comment[];
    readonly files: readonly { readonly path: string }[];
    readonly chosen: string | undefined;
    readonly picked: (id: string) => M;
    /** The reader wants to see it in the diff. */
    readonly opened: (id: string) => M;
    readonly removed: (id: string) => M;
  },
): Html.Element<M, never, Html.Events, HTMLElement, 'nav'> => {
  const drawComment = (comment: Comment) => {
    const { id, index } = comment;
    const text = nameAttachments(comment.text);
    const file = files[index];
    const path = file?.path ?? comment.path ?? 'Unknown file';
    const name = path.slice(path.lastIndexOf('/') + 1);
    const gone = file ? '' : ', no longer in the review';
    const lines = describeLines(comment).toLowerCase() + gone;
    const isChosen = id === chosen;
    const current = isChosen ? 'true' : undefined;
    const stop = isChosen ? '0' : '-1';

    const row = plainButton(h, 'row')
      .class('besideComment')
      .on('click', opened(id))
      .on('focus', picked(id))
      .attr('aria-current', current)
      .attr('aria-label', text + ', ' + path + ', ' + lines)
      .attr('tabindex', stop)
      .children(
        h.span
          .class('besidePlace')
          .children(
            h.span.class('besideName').children(name),
            h.span.class('besideLines').children(', ' + lines),
          ),
        h.span.class('besideText').children(text),
      );

    // The diff has the button for the others.
    const remove = file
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
