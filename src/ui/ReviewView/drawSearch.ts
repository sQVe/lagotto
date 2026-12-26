import { Mount } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { Input } from 'effect/ui/kit';

import { isSearchable } from '../../core/textPattern.ts';
import { drawIcon } from '../../kit/icons/iconElement.ts';
import { icons } from '../../kit/icons/icons.ts';
import { RowKeys } from '../../kit/keyboard/rowKeys.ts';
import { searchedIn } from '../narrowing.ts';
import { matchList } from '../textSearch/matchList.ts';
import { describeMatches } from '../textSearch/textSearch.ts';
import { ReviewMessage } from './definition.ts';
import type { Message, Ready } from './definition.ts';

type H = Html.H<Message>;

const pressInField = ({ key, shift, ctrl, alt, meta, composing }: Html.KeyPayload) => {
  // Together with another key, Down moves or selects inside the field.
  const isPlain = ![shift, ctrl, alt, meta].includes(true);

  if (composing) {
    return undefined;
  }

  switch (key) {
    case 'Enter':
      return ReviewMessage.SteppedMatch({ back: shift });
    case 'ArrowDown':
      return isPlain ? ReviewMessage.EnteredMatches() : undefined;
    case 'Escape':
      return ReviewMessage.ClosedBeside();
    default:
      return undefined;
  }
};

const drawMatches = (h: H, { review, found, at, openMatches }: Ready) => {
  if (!found || found.lines.length === 0) {
    return null;
  }

  const keys = RowKeys({ current: at }).pipe(
    Mount.map((key) =>
      key === 'left' ? ReviewMessage.LeftMatches() : ReviewMessage.ClosedBeside(),
    ),
  );

  return matchList(h, {
    files: review.files,
    lines: found.lines,
    at,
    open: openMatches,
    turned: (file) => ReviewMessage.ToggledMatches({ file }),
    picked: (row) => ReviewMessage.ClickedMatch({ row }),
  }).onMount(keys);
};

const describe = (model: Ready) => {
  const { found, text, at, atMatch } = model;

  if (!isSearchable(text)) {
    return 'Searches only the changes, from two letters.';
  }

  if (!found) {
    return '';
  }

  const { files } = searchedIn(model);
  const also = found.hidden > 0 ? ' · Also in ' + found.hidden + ' hidden' : '';
  const current = atMatch ? at : undefined;

  return describeMatches(found, current, files.length) + also;
};

/** The search of the text in the changes, with what it found. */
export const drawSearch = (
  h: H,
  model: Ready,
): Html.Element<Message, never, Html.Events, HTMLDivElement, 'div'> => {
  const field = Input(h, {
    props: { value: model.text },
    onUpdate: ({ value }) => ReviewMessage.TypedText({ text: value }),
  })
    .class('textQuery')
    .attr('type', 'search')
    .attr('aria-label', 'Search text in changes')
    .attr('placeholder', 'Search changes')
    .attr('autocomplete', 'off')
    .attr('spellcheck', 'false')
    .on('keydown', pressInField, { preventDefault: true });

  return h.div
    .key('search')
    .class('besideTop')
    .children(
      h.div.class('besideHeading', 'textField').children(drawIcon(h, icons.search), field),
      h.p.class('textStatus').attr('role', 'status').children(describe(model)),
      drawMatches(h, model),
    );
};
