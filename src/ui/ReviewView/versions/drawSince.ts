import type { Html } from 'effect/ui/html';

import { button } from '../../../kit/controls/button.ts';
import { tip } from '../../../kit/overlays/Tooltip.ts';
import { plural } from '../../../kit/plural.ts';
import { commands, keysOf } from '../../commands.ts';
import { ReviewMessage } from '../definition.ts';
import type { Message, Ready } from '../definition.ts';
import { totalsOf } from './totals.ts';
import type { Totals } from './totals.ts';
import { hasSince, isSince, nameSince } from './views.ts';

type H = Html.H<Message>;

type Drawn<E extends HTMLElement, Tag extends string> = Html.Element<
  Message,
  never,
  Html.Events,
  E,
  Tag
>;

const wholeName = 'Whole branch';

const drawCells = (h: H, name: string, { files, additions, deletions }: Totals) => [
  h.span.class('viewName').children(name),
  h.span.class('viewFiles').children(h.span(plural(files, 'file'))),
  h.span
    .class('viewCount')
    .attr('data-kind', 'added')
    .children('+' + additions),
  h.span
    .class('viewCount')
    .attr('data-kind', 'removed')
    .children('−' + deletions),
];

const describe = (name: string, { files, additions, deletions }: Totals) =>
  [
    name,
    plural(files, 'file'),
    plural(additions, 'line') + ' added',
    plural(deletions, 'line') + ' removed',
  ].join(', ');

const describeStart = ({ isCopied, when }: NonNullable<Ready['since']>) =>
  isCopied
    ? 'since the version you loaded at ' + when
    : 'compared with the version you had before your last load';

/** The whole branch, and below it what changed since an earlier load, each with its size. */
export const drawViews = (h: H, model: Ready): Drawn<HTMLDivElement, 'div'> => {
  const { since, review } = model;
  const totals = totalsOf(model);
  const views = h.div.class('views');

  if (!since || !hasSince(model)) {
    return views.children(h.div.class('view').children(drawCells(h, wholeName, totals.whole)));
  }

  const isShown = isSince(model);

  const draw = (view: 'whole' | 'since', name: string, about: string, detail: string) => {
    const isOpen = isShown === (view === 'since');
    const pressed = isOpen ? 'true' : 'false';
    const isNew = view === 'since' && since.isNew ? '' : undefined;
    const keys = isOpen ? undefined : keysOf(commands.since);

    return button(h, 'row', ReviewMessage.PickedView({ view }))
      .class('view')
      .attr('aria-label', describe(name, totals[view]))
      .attr('aria-pressed', pressed)
      .attr('data-new', isNew)
      .attrs(tip(about, detail, keys))
      .children(drawCells(h, name, totals[view]));
  };

  return views
    .attr('role', 'group')
    .attr('aria-label', 'Changes to show')
    .children(
      draw('whole', wholeName, 'Every change', 'against ' + review.base),
      draw('since', nameSince(since), plural(since.edits, 'edit'), describeStart(since)),
    );
};

/** The view that is open without the sidebar, while it says something that the reader has to know. */
export const drawSinceAlone = (
  h: H,
  model: Ready,
): { mark?: string; alone?: Drawn<HTMLButtonElement, 'button'> } => {
  const { since, choices, review } = model;

  if (!since || !hasSince(model) || choices.sidebar) {
    return {};
  }

  const isShown = isSince(model);

  if (!isShown && !since.isNew) {
    return {};
  }

  const start = since.isCopied ? 'you copied' : since.when;
  const text = isShown ? nameSince(since) : plural(since.edits, 'edit') + ' since ' + start;
  const name = isShown ? 'Show the whole branch' : 'Show only these edits';
  const pressed = isShown ? 'true' : 'false';
  const isNew = since.isNew ? '' : undefined;

  const alone = button(h, 'small', ReviewMessage.PressedSince())
    .class('sinceButton')
    .attr('aria-pressed', pressed)
    .attr('data-new', isNew)
    .attrs(tip(name, 'against ' + review.base, keysOf(commands.since)))
    .children(h.span(text));

  return { mark: '', alone };
};
