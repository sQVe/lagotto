import type { Html } from 'effect/ui/html';

import type { SimilarEdit } from '../../core/review.ts';
import { matchLimit } from '../../core/review.ts';
import { plainButton } from '../../kit/controls/button.ts';
import { drawIcon } from '../../kit/icons/iconElement.ts';
import { icons } from '../../kit/icons/icons.ts';
import { tip } from '../../kit/overlays/Tooltip.ts';
import { plural } from '../../kit/plural.ts';
import { ReviewMessage } from './definition.ts';
import type { Message, Ready } from './definition.ts';

type H = Html.H<Message>;

type Edits = readonly (typeof SimilarEdit.Type)[];

type Found = Exclude<Ready['similar'], undefined | { readonly problem: string }>;

interface Row {
  readonly row: number;
  readonly edit: Edits[number];
}

const drawRow = (h: H, { row, edit }: Row, at: number | undefined) => {
  const [before, added, after] = edit.excerpt;
  const isCurrent = row === at;
  const marked = isCurrent ? 'true' : undefined;
  const stops = row === (at ?? 0);
  const tabIndex = stops ? '0' : '-1';
  const mark = added === '' ? null : h.mark.class('matchFound').children(added);

  return plainButton(h, 'row')
    .class('matchLine')
    .on('click', ReviewMessage.ClickedSimilar({ row }))
    .attr('data-kind', 'added')
    .attr('aria-current', marked)
    .attr('aria-label', `Line ${edit.line}: ${before}${added}${after}`)
    .attr('tabindex', tabIndex)
    .children(
      h.span.class('matchNumber').children(String(edit.line)),
      h.span.class('matchText').children(before, mark, after),
    );
};

/** The edits come file by file, so a new file starts where the number changes. */
const byFile = (rows: readonly Row[]) => {
  const files: Row[][] = [];

  for (const row of rows) {
    const last = files.at(-1);

    if (last?.[0]?.edit.file === row.edit.file) {
      last.push(row);
    } else {
      files.push([row]);
    }
  }

  return files;
};

const drawGroup = (
  h: H,
  { review, similar }: { readonly review: Ready['review']; readonly similar: Found },
  { title, edits, from }: { readonly title: string; readonly edits: Edits; readonly from: number },
) => {
  if (edits.length === 0) {
    return null;
  }

  const rows = edits.map((edit, place) => ({ row: from + place, edit }));

  const files = byFile(rows).map((own) => {
    const path = review.files[own[0]?.edit.file ?? 0]?.path ?? '';
    const start = path.lastIndexOf('/') + 1;

    const name = h.p
      .class('similarFile')
      .attrs(tip(path))
      .children(
        h.span.class('matchName').children(path.slice(start)),
        h.span.class('matchFolder').children(path.slice(0, Math.max(0, start - 1))),
      );

    return h.div.children(
      name,
      own.map((row) => drawRow(h, row, similar.at)),
    );
  });

  return h.section
    .attr('aria-label', title)
    .children(h.h3.class('similarGroup').children(title), files);
};

const describe = ({ swap, same, other, more, hidden }: Found) => {
  if (!swap) {
    return 'No words are replaced here, so there is nothing to compare.';
  }

  const total = same.length + other.length;
  const first = more ? 'The first ' + matchLimit + ' similar edits.' : '';
  const said = total === 0 ? 'No similar edits found.' : first;
  const left = hidden === 0 ? '' : `Not compared with ${plural(hidden, 'hidden file')}.`;

  return [said, left].filter((part) => part !== '').join(' ');
};

/** The edits that replaced the same words, and what those were replaced with. */
export const drawSimilar = (
  h: H,
  { review, similar }: Ready,
): Html.Element<Message, never, Html.Events, HTMLDivElement, 'div'> => {
  const drawContent = () => {
    if (!similar) {
      return null;
    }

    if ('problem' in similar) {
      return h.p.class('textStatus').attr('role', 'alert').children(similar.problem);
    }

    const { swap, same, other } = similar;
    const about = { review, similar };

    const compared = swap
      ? h.p
          .class('similarSwap')
          .children(
            h.span.class('similarOld').children(swap.from),
            drawIcon(h, icons.next),
            h.span.class('similarNew').children(swap.to || 'nothing'),
          )
      : null;

    const list = h.nav
      .class('matchList')
      .attr('aria-label', 'Similar edits')
      .children(
        drawGroup(h, about, { title: 'Same edit', edits: same, from: 0 }),
        drawGroup(h, about, {
          title: 'Same code, changed differently',
          edits: other,
          from: same.length,
        }),
      );

    const shownList = same.length + other.length > 0 ? list : null;

    return h.div
      .class('similarFound')
      .children(
        compared,
        h.p.class('textStatus').attr('role', 'status').children(describe(similar)),
        shownList,
      );
  };

  return h.div
    .key('similar')
    .class('besideTop')
    .children(h.h2.class('besideHeading').children('Similar edits'), drawContent());
};
