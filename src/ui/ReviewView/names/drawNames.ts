import type { Html } from 'effect/ui/html';

import { showHidden } from '../../../core/hiddenCharacters.ts';
import type { NamePlaces } from '../../../core/review.ts';
import { plainButton } from '../../../kit/controls/button.ts';
import { drawIcon } from '../../../kit/icons/iconElement.ts';
import { icons } from '../../../kit/icons/icons.ts';
import { plural } from '../../../kit/plural.ts';
import { ReviewMessage } from '../definition.ts';
import type { Message, Ready } from '../definition.ts';
import { shownName } from '../updates/naming.ts';
import { groupsOf, placesOf } from './answers.ts';
import type { FoundName, NameAnswer } from './answers.ts';
import { drawPlaces } from './drawPlaces.ts';

type H = Html.H<Message>;

type Group = (typeof NamePlaces.Type)['uses'];

const describeSkipped = ({ tooLong, otherLanguages }: FoundName['found']) => {
  const long =
    tooLong === 0 ? '' : `Does not cover ${plural(tooLong, 'file')} over 1 MB with this name.`;

  const others = plural(otherLanguages, 'file in another language', 'files in other languages');
  const other = otherLanguages === 0 ? '' : `Does not cover ${others} that may use it.`;

  return [long, other].filter(Boolean).join(' ');
};

const describeStop = ({ stopped }: FoundName['found']) => {
  switch (stopped) {
    case undefined:
      return '';
    case 'forwarded':
      return 'Lagotto cannot tell which call supplied the value to the forwarding function.';
    case 'parameter':
      return 'Lagotto cannot follow this name past the function parameter.';
    case 'caller':
      return 'Lagotto cannot tell which call passed this name in.';
    case 'value':
      return 'Lagotto cannot follow it further than the line where it is passed in.';
    case 0:
      return 'Lagotto found no calls to this function outside tests.';
    default:
      return `${stopped} places call this function, so Lagotto cannot tell which value was passed in.`;
  }
};

const users = {
  tests: 'Only tests use this.',
  nothing: 'Nothing uses this yet.',
  new: 'Only new code uses this.',
};

const describeUsers = ({ only, lost }: FoundName['found']) => {
  if (only) {
    return users[only];
  }

  return lost === undefined ? '' : `Lagotto cannot tell what else uses ${showHidden(lost)}.`;
};

const describe = (found: FoundName['found']) => {
  const { definitions, uses, unknown, from, only, lost } = found;
  const skipped = describeSkipped(found);

  if (definitions.total === 0) {
    const others = unknown.total > 1 ? '. These places have the same name.' : '.';

    return ['Lagotto cannot tell where this is defined' + others, skipped].join(' ').trim();
  }

  const origin =
    from === undefined ? '' : `Imported from ${from}, where Lagotto finds no definition.`;

  const isKnown = only !== undefined || lost !== undefined;
  const isAlone = uses.total + unknown.total === 0 && skipped === '' && !isKnown;

  return [describeStop(found), origin, isAlone ? 'Not used anywhere else.' : skipped]
    .filter(Boolean)
    .join(' ');
};

const describeLimit = ({ total, places }: Group) =>
  total > places.length ? `Only the first ${places.length} are listed.` : undefined;

const nameDefinitions = ({ definitions, from }: FoundName['found']) => {
  if (from !== undefined) {
    return 'Import';
  }

  return definitions.total === 1 ? 'Definition' : plural(definitions.total, 'definition');
};

/** What to call code that the version before has too. */
const describeOld = ({ since, base }: Ready['review']) =>
  since === undefined ? 'Already on ' + base : 'Already there';

const drawFound = (h: H, answer: FoundName, review: Ready['review']) => {
  const { found, row: at, listsUnknown } = answer;
  const { definitions, unknown, uses } = found;
  const { groups, unknownAt } = groupsOf(answer);

  const titles = {
    definitions: nameDefinitions(found),
    passedIn: 'Passed in',
    uses: plural(uses.total, 'use'),
    callers: 'Called by, step by step',
  };

  const inReview = new Set<string>();

  for (const { file, path } of placesOf(answer)) {
    if (file !== undefined) {
      inReview.add(path);
    }
  }

  const describeCaller = ({ name, isNew }: NonNullable<Group['places'][number]['caller']>) => ({
    name: showHidden(name),
    note: isNew ? 'New' : describeOld(review),
  });

  const drawRows = ({ places }: Group, from: number) =>
    drawPlaces(h, {
      rows: places.map(({ caller, ...place }, index) => ({
        ...place,
        ...(caller && { caller: describeCaller(caller) }),
        row: from + index,
      })),
      at,
      noteOf: (path) => (inReview.has(path) ? undefined : 'Not changed'),
      clicked: (row) => ReviewMessage.ClickedNamedPlace({ row }),
    });

  const drawLimit = (group: Group) => {
    const limit = describeLimit(group);

    return limit === undefined ? null : h.p.class('textStatus').children(limit);
  };

  const drawGroup = (title: string, group: Group, from: number) =>
    group.total === 0
      ? null
      : h.section
          .attr('aria-label', title)
          .children(
            h.h3.class('placeGroup').children(title),
            drawRows(group, from),
            drawLimit(group),
          );

  const drawUnknown = () => {
    if (unknown.total === 0) {
      return null;
    }

    const title =
      definitions.total > 0
        ? plural(unknown.total, 'possible use')
        : plural(unknown.total, 'place') + ' with this name';

    const expanded = listsUnknown ? 'true' : 'false';
    const from = unknownAt;

    // The keyboard goes into the list at the button when no row takes it.
    const isAtUnknown = at !== undefined && at >= from;
    const hasNoRow = from === 0 || isAtUnknown;
    const stop = !listsUnknown && hasNoRow ? '0' : undefined;

    const heading = plainButton(h, 'row')
      .class('matchFile', 'placeToggle')
      .on('click', ReviewMessage.ToggledUnknown())
      .attr('aria-expanded', expanded)
      .attr('tabindex', stop)
      .children(drawIcon(h, icons.open), title);

    const rows = listsUnknown ? drawRows(unknown, from) : null;
    const limit = listsUnknown ? drawLimit(unknown) : null;

    return h.section.attr('aria-label', title).children(heading, rows, limit);
  };

  return h.nav
    .class('matchList')
    .attr('aria-label', 'Definition and uses')
    .children(
      ...groups.map(({ kind, group, from }) => drawGroup(titles[kind], group, from)),
      drawUnknown(),
    );
};

/** A name on a removed line leads to places that may be gone by now. */
const describeSide = ({ at }: FoundName) =>
  at?.side === 'before' ? 'This is the code before the change.' : '';

const describeLines = ({ at }: NameAnswer) => {
  if (at?.last === undefined) {
    return '';
  }

  return at.last === at.line ? `line ${at.line}` : `lines ${at.line} to ${at.last}`;
};

const sayFound = (answer: FoundName) => {
  const lines = describeLines(answer);
  const around = lines === '' ? '' : `The function around ${lines}.`;

  return [describeUsers(answer.found), around, describeSide(answer), describe(answer.found)]
    .filter(Boolean)
    .join(' ');
};

const say = (answer: NameAnswer | undefined, letters: boolean) => {
  if (answer?.state === 'found') {
    return sayFound(answer);
  }

  if (answer?.state === 'failed') {
    return answer.problem;
  }

  if (answer?.state === 'nothing' && answer.at?.last !== undefined) {
    return `Lagotto finds no function with a name around ${describeLines(answer)}.`;
  }

  const again = letters ? ', then press D.' : ', then ask again.';

  return answer?.state === 'nothing'
    ? 'No name to look up here. Click or search for a name in TypeScript or JavaScript' + again
    : 'Looking…';
};

/** Where a name is defined and used. */
export const drawNames = (
  h: H,
  model: Ready,
): Html.Element<Message, never, Html.Events, HTMLDivElement, 'div'> => {
  const answer = shownName(model);
  const isFound = answer?.state === 'found';
  const heading = isFound ? answer.found.name : 'Definition and uses';
  const role = answer?.state === 'failed' ? 'alert' : 'status';
  const list = isFound ? drawFound(h, answer, model.review) : null;

  return h.div
    .key('names')
    .class('besideTop')
    .children(
      h.h2.class('besideHeading').children(heading),
      h.p.class('textStatus').attr('role', role).children(say(answer, model.choices.letters)),
      list,
    );
};
