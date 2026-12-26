import type { Html } from 'effect/ui/html';

import { showHidden } from '../../core/hiddenCharacters.ts';
import type { Found } from '../../core/review.ts';
import { plainButton } from '../../kit/controls/button.ts';
import { drawIcon } from '../../kit/icons/iconElement.ts';
import { icons } from '../../kit/icons/icons.ts';
import { oneLine } from '../../kit/oneLine.ts';
import { menuFor } from '../../kit/overlays/contextMenu.ts';
import { tip } from '../../kit/overlays/Tooltip.ts';
import { plural } from '../../kit/plural.ts';
import { ColorCode, shortLead } from '../DiffView/codeColors.ts';
import { groupByFile, matchAt } from './textSearch.ts';
import type { FoundFile } from './textSearch.ts';

interface MatchList<M> {
  readonly files: readonly { readonly path: string }[];
  readonly lines: (typeof Found.Type)['lines'];
  /** The match the reader is at. */
  readonly at: number;
  /** The files that show their lines. */
  readonly open: readonly number[];
  readonly turned: (file: number) => M;
  readonly picked: (row: number) => M;
}

/** Little enough that a narrow list still shows what is after the match. */
const leadSize = 10;

const tabIndex = (stops: boolean) => (stops ? '0' : '-1');

export const matchList = <M>(
  h: Html.H<M>,
  { files, lines, at, open, turned, picked }: MatchList<M>,
): Html.Element<M, never, Html.Events, HTMLElement, 'nav'> => {
  const current = matchAt(lines, at)?.row;
  const found = groupByFile(lines);
  const currentFile = current === undefined ? undefined : lines[current]?.file;

  const drawLine = ({ row, line }: FoundFile['rows'][number]) => {
    const { excerpt } = line;
    const [lead, match, after] = excerpt;
    const path = files[line.file]?.path ?? '';
    const { before, from } = shortLead(lead, leadSize);
    const isCurrent = row === current;
    const marked = isCurrent ? 'true' : undefined;
    const said = `Line ${line.line}, ${line.kind}: ${before}${match}${after}`;

    return plainButton(h, 'row')
      .key(`${line.kind} ${String(line.line)}`)
      .class('matchLine')
      .on('click', picked(row))
      .attr('data-kind', line.kind)
      .attr('data-row', String(row))
      .attr('aria-current', marked)
      .attr('aria-label', said)
      .attr('tabindex', tabIndex(isCurrent))
      .children(
        h.span.class('matchNumber').children(String(line.line)),
        h.span
          .class('matchText')
          .onMount(ColorCode({ path, excerpt, from }))
          .children(before, h.mark.class('matchFound').children(match), after),
      );
  };

  const drawFile = ({ file, count, rows }: FoundFile) => {
    const path = showHidden(files[file]?.path ?? '');
    const shown = oneLine(path);
    const start = shown.lastIndexOf('/') + 1;
    const isOpen = open.includes(file);
    const expanded = isOpen ? 'true' : 'false';
    // Tab stops at the current line, or at its file while that is closed.
    const stops = file === currentFile && !isOpen;
    const marked = stops ? 'true' : undefined;
    const matches = plural(count, 'match', 'matches');

    const heading = plainButton(h, 'row')
      .class('matchFile')
      .on('click', turned(file))
      .attr('aria-expanded', expanded)
      .attr('aria-current', marked)
      .attr('aria-label', path + ', ' + matches)
      .attr('tabindex', tabIndex(stops))
      .attrs(tip(path, matches))
      .attrs(menuFor('foundFile', file))
      .children(
        drawIcon(h, icons.open),
        h.span.class('matchName').children(shown.slice(start)),
        h.span.class('matchFolder').children(shown.slice(0, Math.max(0, start - 1))),
        h.span.class('matchCount').children(String(count)),
      );

    const drawn = isOpen ? rows.map(drawLine) : null;

    return h.div.key(String(file)).children(heading, drawn);
  };

  return h.nav.class('matchList').attr('aria-label', 'Matches').children(found.map(drawFile));
};
