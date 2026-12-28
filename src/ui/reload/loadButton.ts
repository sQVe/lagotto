import type { Html } from 'effect/ui/html';

import type { FoundChanges } from '../../core/review.ts';
import { button } from '../../kit/controls/button.ts';
import { drawIcon } from '../../kit/icons/iconElement.ts';
import { icons } from '../../kit/icons/icons.ts';
import { tip } from '../../kit/overlays/Tooltip.ts';
import { plural } from '../../kit/plural.ts';
import { commands, keysOf } from '../commands.ts';

interface LoadButton<M> {
  readonly newer: FoundChanges;
  /** The computer that pushed work which is not here. */
  readonly from?: string | undefined;
  readonly isLoading: boolean;
  readonly pressed: M;
}

export const hasNews = ({ branch, files, added }: FoundChanges): boolean =>
  branch !== undefined || files.length + added > 0;

/** Says that the review is out of date, and loads the changes. */
export const loadButton = <M>(
  h: Html.H<M>,
  { newer, from, isLoading, pressed }: LoadButton<M>,
): Html.Element<M, never, Html.Events, HTMLButtonElement, 'button'> => {
  const { name } = commands.load;
  const { branch, files, added } = newer;
  const count = files.length + added;
  // Another branch is another review, so counting its files would say little.
  const unlisted = added === count ? 'not listed yet' : added + ' not listed yet';
  const about = added === 0 ? '' : ', ' + unlisted;
  const changed = plural(count, 'file') + ' changed since you loaded' + about;
  const here = branch === undefined ? changed : branch + ' is checked out now';
  const pushed = from === undefined ? [] : ['New work is pushed from ' + from];
  const reason = [...pushed, ...(hasNews(newer) ? [here] : [])].join('. ');
  const number = branch === undefined && count > 0 ? String(count) : '';
  const action = isLoading ? 'Loading changes…' : name;
  const detail = isLoading ? 'You can keep reading' : reason;
  const keys = isLoading ? undefined : keysOf(commands.load);
  const busy = isLoading ? 'true' : 'false';

  return button(h, 'icon', pressed)
    .class('loadButton')
    .attr('aria-label', name + ', ' + reason)
    .attr('aria-busy', busy)
    .attrs(tip(action, detail, keys))
    .children(drawIcon(h, icons.reload), number);
};
