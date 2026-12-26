import type { Html } from 'effect/ui/html';

import type { NamedPlace } from '../../core/review.ts';
import { plainButton } from '../../kit/controls/button.ts';
import { tip } from '../../kit/overlays/Tooltip.ts';
import { ColorCode } from '../DiffView/codeColors.ts';
import type { Message } from './definition.ts';

type H = Html.H<Message>;

/** A line of a file that the area lists. */
export interface PlaceRow {
  readonly row: number;
  readonly path: string;
  readonly line: number;
  readonly excerpt: (typeof NamedPlace.Type)['excerpt'];
}

interface Places {
  /** The places, file by file. */
  readonly rows: readonly PlaceRow[];
  /** The row that the reader went to. */
  readonly at: number | undefined;
  /** The row that Tab goes to before that. */
  readonly first?: number;
  /** Whether each line was added. */
  readonly areAdded?: boolean;
  /** What to say beside the name of a file. */
  readonly noteOf?: (path: string) => string | undefined;
  readonly clicked: (row: number) => Message;
}

/** Enough to show how a line declares a name, or to tell lines with the same edit apart. */
const leadSize = 28;

const drawRow = (
  h: H,
  { row, path, line, excerpt: [lead, found, after] }: PlaceRow,
  { at, first = 0, areAdded = false, clicked }: Places,
) => {
  const cut = Math.max(0, lead.length - leadSize);
  const before = cut > 0 ? '…' + lead.slice(cut + 1) : lead;
  // Without its start, a line could get the colors of a text that it only ends.
  const isWhole = !lead.startsWith('…');
  const whole = isWhole ? lead + found + after : '';
  const name = path.slice(path.lastIndexOf('/') + 1);
  const marked = row === at ? 'true' : undefined;
  const tabIndex = row === (at ?? first) ? '0' : '-1';
  const mark = found === '' ? null : h.mark.class('matchFound').children(found);
  const kind = areAdded ? 'added' : undefined;

  return plainButton(h, 'row')
    .class('matchLine')
    .on('click', clicked(row))
    .attr('data-kind', kind)
    .attr('aria-current', marked)
    .attr('aria-label', `${name}, line ${line}: ${before}${found}${after}`)
    .attr('tabindex', tabIndex)
    .children(
      h.span.class('matchNumber').children(String(line)),
      h.span
        .class('matchText', 'placeText')
        .onMount(ColorCode({ path, line: whole, from: cut }))
        .children(
          h.span.class('placeLead').children(before),
          mark,
          h.span.class('placeRest').children(after),
        ),
    );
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
    const start = path.lastIndexOf('/') + 1;
    const note = places.noteOf?.(path);
    const beside = note === undefined ? null : h.span.class('placeNote').children(note);

    const name = h.p
      .class('placeFile')
      .attrs(tip(path))
      .children(
        h.span.class('matchName').children(path.slice(start)),
        h.span.class('matchFolder').children(path.slice(0, Math.max(0, start - 1))),
        beside,
      );

    return h.div.children(
      name,
      own.map((row) => drawRow(h, row, places)),
    );
  });
