import type { Html } from 'effect/ui/html';

import { showHidden } from '../../../core/hiddenCharacters.ts';
import type { NamedPlace } from '../../../core/review.ts';
import { plainButton } from '../../../kit/controls/button.ts';
import { oneLine } from '../../../kit/oneLine.ts';
import { tip } from '../../../kit/overlays/Tooltip.ts';
import { ColorCode, shortLead } from '../../DiffView/codeColors.ts';
import type { Message } from '../definition.ts';

type H = Html.H<Message>;

/** A line of a file that the area lists. */
export interface PlaceRow {
  readonly row: number;
  readonly path: string;
  readonly line: number;
  readonly excerpt: (typeof NamedPlace.Type)['excerpt'];
  /** The function that the line is in and what to say about it, to show in place of the code. */
  readonly caller?: { readonly name: string; readonly note: string };
}

interface Places {
  /** The places, file by file. */
  readonly rows: readonly PlaceRow[];
  /** The row that the reader went to. */
  readonly at: number | undefined;
  /** The row that Tab goes to before that. */
  readonly first?: number;
  /** What to say beside the name of a file. */
  readonly noteOf?: (path: string) => string | undefined;
  readonly clicked: (row: number) => Message;
}

/** Enough to show how a line declares a name. */
const leadSize = 28;

const drawRow = (
  h: H,
  { row, path, line, excerpt, caller }: PlaceRow,
  { at, first = 0, clicked }: Places,
) => {
  const [lead, found, after] = excerpt;
  const { before, from } = shortLead(lead, leadSize);
  const name = showHidden(path.slice(path.lastIndexOf('/') + 1));
  const marked = row === at ? 'true' : undefined;
  const tabIndex = row === (at ?? first) ? '0' : '-1';
  const mark = found === '' ? null : h.mark.class('matchFound').children(found);
  const says = caller ? `${caller.name}, ${caller.note}` : `${before}${found}${after}`;

  const text = caller
    ? h.span
        .class('matchText', 'callerText')
        .children(
          h.span.class('callerName').children(caller.name),
          h.span.class('placeNote').children(caller.note),
        )
    : h.span
        .class('matchText', 'placeText')
        .onMount(ColorCode({ path, excerpt, from }))
        .children(
          h.span.class('placeLead').children(before),
          mark,
          h.span.class('placeRest').children(after),
        );

  return plainButton(h, 'row')
    .class('matchLine')
    .on('click', clicked(row))
    .attr('data-row', String(row))
    .attr('aria-current', marked)
    .attr('aria-label', `${name}, line ${line}: ${says}`)
    .attr('tabindex', tabIndex)
    .children(h.span.class('matchNumber').children(String(line)), text);
};

const byFile = (rows: readonly PlaceRow[]) => {
  const files: PlaceRow[][] = [];

  for (const row of rows) {
    const last = files.at(-1);

    if (last?.[0]?.path === row.path) {
      last.push(row);
    } else {
      files.push([row]);
    }
  }

  return files;
};

/** Lines below the names of their files, each of which goes to its place. */
export const drawPlaces = (
  h: H,
  places: Places,
): readonly Html.Element<Message, never, Html.Events, HTMLDivElement, 'div'>[] =>
  byFile(places.rows).map((own) => {
    const path = own[0]?.path ?? '';
    const whole = showHidden(path);
    const shown = oneLine(whole);
    const start = shown.lastIndexOf('/') + 1;
    const note = places.noteOf?.(path);
    const beside = note === undefined ? null : h.span.class('placeNote').children(note);

    const name = h.p
      .class('placeFile')
      .attrs(tip(whole))
      .children(
        h.span.class('matchName').children(shown.slice(start)),
        h.span.class('matchFolder').children(shown.slice(0, Math.max(0, start - 1))),
        beside,
      );

    return h.div.children(
      name,
      own.map((row) => drawRow(h, row, places)),
    );
  });
