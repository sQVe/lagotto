import type { Html } from 'effect/ui/html';

import { button } from '../../../kit/controls/button.ts';
import { tip } from '../../../kit/overlays/Tooltip.ts';
import { plural } from '../../../kit/plural.ts';
import { commands, keysOf } from '../../commands.ts';
import { ReviewMessage } from '../definition.ts';
import type { Message, Ready } from '../definition.ts';
import { hasSince, isSince } from './views.ts';

type H = Html.H<Message>;

type SinceButton = Html.Element<Message, never, Html.Events, HTMLButtonElement, 'button'>;

/** Turns between the whole branch and what changed since an earlier load. */
export const drawSince = (h: H, model: Ready): SinceButton | null => {
  const { since, review } = model;

  if (!since || !hasSince(model)) {
    return null;
  }

  const isShown = isSince(model);
  const against = 'against ' + review.base;
  const edits = plural(since.edits, 'edit') + ' since ' + since.when;
  const text = isShown ? 'Since ' + since.when : edits;

  const name = isShown ? 'Show the whole branch' : 'Show only these edits';
  const pressed = isShown ? 'true' : 'false';
  const isNew = since.isNew ? '' : undefined;

  return button(h, 'small', ReviewMessage.PressedSince())
    .class('sinceButton')
    .attr('aria-pressed', pressed)
    .attr('data-new', isNew)
    .attrs(tip(name, against, keysOf(commands.since)))
    .children(h.span(text));
};

/** The same without the sidebar, while it says something that the reader has to know. */
export const drawSinceAlone = (
  h: H,
  model: Ready,
): { mark?: string; alone?: SinceButton | null } => {
  const isTelling = isSince(model) || model.since?.isNew === true;

  return isTelling && !model.choices.sidebar ? { mark: '', alone: drawSince(h, model) } : {};
};
