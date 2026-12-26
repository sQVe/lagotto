import type { Html } from 'effect/ui/html';

import type { SimilarEdit } from '../../core/review.ts';
import { matchLimit } from '../../core/review.ts';
import { drawIcon } from '../../kit/icons/iconElement.ts';
import { icons } from '../../kit/icons/icons.ts';
import { plural } from '../../kit/plural.ts';
import { ReviewMessage } from './definition.ts';
import type { Message, Ready } from './definition.ts';
import { drawPlaces } from './drawPlaces.ts';

type H = Html.H<Message>;

type Edits = readonly (typeof SimilarEdit.Type)[];

type Found = Exclude<Ready['similar'], undefined | { readonly problem: string }>;

const drawGroup = (
  h: H,
  { review, similar }: { readonly review: Ready['review']; readonly similar: Found },
  { title, edits, from }: { readonly title: string; readonly edits: Edits; readonly from: number },
) => {
  if (edits.length === 0) {
    return null;
  }

  const files = drawPlaces(h, {
    rows: edits.map(({ file, line, excerpt }, place) => ({
      row: from + place,
      path: review.files[file]?.path ?? '',
      line,
      excerpt,
    })),
    at: similar.at,
    areAdded: true,
    clicked: (row) => ReviewMessage.ClickedSimilar({ row }),
  });

  return h.section
    .attr('aria-label', title)
    .children(h.h3.class('placeGroup').children(title), files);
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
