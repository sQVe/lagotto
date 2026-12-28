import { Schema } from 'effect';

import { examplesOf } from '../example.ts';
import type { Example } from '../example.ts';
import { drawIcon } from '../icons/iconElement.ts';
import { icons } from '../icons/icons.ts';
import { tip } from '../overlays/Tooltip.ts';
import { button } from './button.ts';

const example = examplesOf('Button', Schema.Boolean);

const asWord = (on: boolean) => (on ? 'true' : 'false');

export const examples: readonly Example[] = [
  example('main', 'Filled, for the one thing to do on a page.', false, (h, on, change) =>
    button(h, 'main', change(!on)).children('Open project…'),
  ),
  example('icon', 'An icon alone. Pointing at it shows its name.', false, (h, on, change) =>
    button(h, 'icon', change(!on))
      .attr('aria-label', 'Settings')
      .attrs(tip('Settings'))
      .children(drawIcon(h, icons.settings)),
  ),
  example('pressed', 'Filled while it is on. Press it to turn it off.', true, (h, on, change) =>
    button(h, 'icon', change(!on))
      .attr('aria-label', 'Show only one file')
      .attr('aria-pressed', asWord(on))
      .attrs(tip('Show only one file'))
      .children(drawIcon(h, icons.oneFile)),
  ),
  example('small', 'Small text, for a button inside a line.', false, (h, on, change) =>
    button(h, 'small', change(!on)).children('Show all'),
  ),
  example('link', 'Looks like a link, but does something here.', false, (h, on, change) =>
    button(h, 'link', change(!on)).children('Show all files'),
  ),
  example('disabled', 'Pale, with nothing behind it.', false, (h, on, change) =>
    button(h, 'link', change(!on)).attr('disabled', '').children('Show all files'),
  ),
  example('clear', 'A small cross after the words it takes away.', false, (h, on, change) =>
    h.div
      .class('libraryBeside')
      .children(
        '3 files hidden',
        button(h, 'clear', change(!on))
          .attr('aria-label', 'Show the hidden files')
          .attrs(tip('Show the hidden files'))
          .children(drawIcon(h, icons.clear)),
      ),
  ),
  example('row', 'As wide as its list, with the text at the start.', false, (h, on, change) =>
    button(h, 'row', change(!on)).children('src/app/main.ts'),
  ),
  example('heading', 'The arrow turns when you press it.', true, (h, isOpen, change) =>
    button(h, 'heading', change(!isOpen))
      .attr('aria-expanded', asWord(isOpen))
      .children(drawIcon(h, icons.open), 'Tests'),
  ),
];
