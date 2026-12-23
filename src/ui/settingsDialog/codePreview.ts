import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';

import { codeStyle } from '../../kit/style/codeStyle.ts';
import type { CodeStyle } from '../../kit/style/codeStyle.ts';

type Token =
  | 'plain'
  | 'word'
  | 'keyword'
  | 'string'
  | 'comment'
  | 'constant'
  | 'function'
  | 'parameter';

type Part = readonly [text: string, token?: Token];

interface Line {
  readonly number: number;
  readonly change?: 'added' | 'removed';
  readonly parts: readonly Part[];
}

const lines: readonly Line[] = [
  { number: 21, parts: [['// Drops a job at the limit', 'comment']] },
  {
    number: 22,
    parts: [
      ['export const', 'keyword'],
      [' '],
      ['drain', 'function'],
      [' = ('],
      ['jobs', 'parameter'],
      [', '],
      ['limit', 'parameter'],
      [') => {'],
    ],
  },
  {
    number: 23,
    change: 'removed',
    parts: [['\t'], ['if', 'keyword'], [' (jobs.length > '], ['5', 'word'], [') {']],
  },
  {
    number: 23,
    change: 'added',
    parts: [['\t'], ['if', 'keyword'], [' (jobs.length > '], ['limit', 'word'], [') {']],
  },
  {
    number: 24,
    parts: [
      ['\t\t'],
      ['warn', 'function'],
      ['('],
      ["'dropped'", 'string'],
      [', '],
      ['10', 'constant'],
      [');'],
    ],
  },
];

/** A few lines of a diff that show what a choice does, because the dialog covers the real one. */
export const codePreview = <M>(h: Html.H<M>, style: CodeStyle): View.Content<M> =>
  h.div
    .class('codePreview')
    .attr('aria-hidden', 'true')
    .style(codeStyle(style))
    .children(
      lines.map(({ number, change, parts }) =>
        h.div
          .class('previewLine')
          .attr('data-change', change)
          .children(
            h.span.class('previewNumber').children(String(number)),
            h.span
              .class('previewCode')
              .children(
                parts.map(([text, token = 'plain']) =>
                  h.span.attr('data-token', token).children(text),
                ),
              ),
          ),
      ),
    );
