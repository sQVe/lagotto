import { Mount } from 'effect/ui';
import type { Html } from 'effect/ui/html';

import { button } from '../../../kit/controls/button.ts';
import { drawIcon } from '../../../kit/icons/iconElement.ts';
import { icons } from '../../../kit/icons/icons.ts';
import { RowKeys } from '../../../kit/keyboard/rowKeys.ts';
import { tip, Tooltip } from '../../../kit/overlays/Tooltip.ts';
import { ageOf } from '../../branchRow/branchRow.ts';
import { openProjectName } from '../../commands.ts';
import { Logo } from '../../Logo.ts';
import { ReviewMessage } from '../definition.ts';
import type { Empty, Message } from '../definition.ts';
import { drawRestore } from '../drawing.ts';

type H = Html.H<Message>;

const drawReviews = (h: H, { reviews, now }: Empty) => {
  const describeProject = ({ name, path }: Empty['reviews'][number]['project']) => {
    // Two projects can have the same name.
    const isShared = reviews.some(({ project }) => project.name === name && project.path !== path);
    const isInPath = path.endsWith('/' + name);

    if (!isShared) {
      return name;
    }

    return isInPath ? path : name + ' in ' + path;
  };

  const rows = reviews.map(({ folder, name, project, opened, isOutdated }) => {
    const says = 'Changed since you were here';
    const age = ageOf(opened, now);
    const when = age === 'now' ? age : age + ' ago';

    const mark = isOutdated
      ? h.span.class('startMark').attr('role', 'img').attr('aria-label', says).attrs(tip(says))
      : drawIcon(h, icons.branch).class('startIcon');

    return button(h, 'row', ReviewMessage.PickedOpened({ folder }))
      .key(folder)
      .class('startRow')
      .children(
        mark,
        h.span.class('startName').attrs(tip(name)).children(name),
        h.span.class('startQuiet').attrs(tip(project.path)).children(describeProject(project)),
        h.span.class('startAge').children(when),
      );
  });

  return h.nav
    .class('startList')
    .attr('aria-label', 'Opened last')
    .children(h.h2.class('startHeading').children('Opened last'), rows);
};

/** The window without a review: the ones to go back to, and the way to open a project. */
export const drawStart = (
  h: H,
  model: Empty,
  picksFolders: boolean,
): Html.Element<Message, never, Html.Events, HTMLDivElement, 'div'> => {
  const { reviews, problem } = model;
  const isFirst = reviews.length === 0;
  const keys = RowKeys({ current: 0 }).pipe(Mount.map(() => ReviewMessage.MovedFocus()));

  const variant = isFirst ? 'main' : 'link';
  const logo = isFirst ? Logo(h, {}) : null;
  const opened = isFirst ? null : drawReviews(h, model);

  const reason =
    problem === undefined ? null : h.p.class('noticeText').attr('role', 'alert').children(problem);

  const open = button(h, variant, ReviewMessage.RequestedProject()).children(openProjectName);

  const drop = isFirst ? h.p.children('or drop a folder here') : null;

  const ways = picksFolders
    ? [open, drop]
    : [h.p.children('To open a project, start Lagotto with --repo and its folder.')];

  const page = h.main
    .class('notice', 'noticePage', 'start')
    .onMount(keys)
    .children(logo, reason, opened, ways);

  const alerts = h.div.class('alerts').children(drawRestore(h, model));

  return h.div.children(page, Tooltip(h, {}), alerts);
};
