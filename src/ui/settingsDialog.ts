import { Schema } from 'effect';
import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { Input } from 'effect/ui/kit';

import { defaultChoices, SyntaxTheme, TabWidth, textSizes } from '../core/choices.ts';
import type { ChoiceChanges, Choices } from '../core/choices.ts';
import { listPatterns } from '../core/pathPatterns.ts';
import { plainText } from '../core/plainText.ts';
import type { Review } from '../core/review.ts';
import { button, plainButton } from '../kit/button.ts';
import { ownFont } from '../kit/codeStyle.ts';
import { dialog, dialogFooter } from '../kit/dialog.ts';
import { icons } from '../kit/icons.ts';
import { numberField } from '../kit/numberField.ts';
import { plural } from '../kit/plural.ts';
import { select } from '../kit/select.ts';
import { switchControl } from '../kit/switch.ts';
import { tip } from '../kit/Tooltip.ts';
import { codePreview } from './codePreview.ts';
import { syntax } from './filterMenu.ts';
import type { HiddenBy, Hiding } from './hiding.ts';
import { layouts, whitespaceName, wrapName } from './ViewMenu.ts';

export const Page = Schema.Literals(['appearance', 'diff', 'files']);

/** The choices that have a place in Settings. */
export const Setting = Schema.Literals([
  'font',
  'textSize',
  'tabWidth',
  'syntaxTheme',
  'layout',
  'wrap',
  'hideWhitespace',
  'markdown',
  'hideEverywhere',
  'hide',
]);

type Setting = typeof Setting.Type;

interface SettingsDialog<M> {
  readonly open: boolean;
  /** Nothing before the dialog first opens. */
  readonly page: typeof Page.Type | undefined;
  readonly choices: typeof Choices.Type;
  /** Whether the font that the reader wants cannot draw code. */
  readonly lacksFont: boolean;
  /** The fonts to suggest, once they are known. */
  readonly fonts: readonly string[];
  readonly review: Pick<typeof Review.Type, 'base' | 'lagottoFile'>;
  readonly hiddenBy: typeof HiddenBy.Type;
  readonly passed: Hiding['passed'];
  /** Why a choice is not saved. What the page says about it is out of reach while this is open. */
  readonly problem: string | undefined;
  readonly closed: M;
  /** The reader went to the field for the font. */
  readonly focusedFont: M;
  readonly pickedPage: (page: typeof Page.Type) => M;
  readonly changed: (changes: typeof ChoiceChanges.Type) => M;
  /** Puts a setting back to its default. */
  readonly restored: (setting: Setting, changes: typeof ChoiceChanges.Type) => M;
}

const pages = [
  { page: 'appearance', name: 'Appearance', icon: icons.appearance },
  { page: 'diff', name: 'Diff', icon: icons.diff },
  { page: 'files', name: 'Files', icon: icons.folder },
] as const;

export const controlOf = (setting: Setting): string => 'setting-' + setting;

const patternLength = 100;

const themeNames: Record<typeof SyntaxTheme.Type, string> = {
  lagotto: 'Lagotto',
  github: 'GitHub',
  catppuccin: 'Catppuccin',
  gruvbox: 'Gruvbox',
  solarized: 'Solarized',
};

const fontList = 'installed-fonts';

export const settingsDialog = <M>(h: Html.H<M>, settings: SettingsDialog<M>): View.Content<M> => {
  const { open, page, choices, review, hiddenBy, passed, problem } = settings;
  const { base, lagottoFile } = review;

  const drawIcon = (path: string) =>
    h.svg.attr('viewBox', '0 0 16 16').attr('aria-hidden', 'true').children(h.path.attr('d', path));

  const drawText = (name: string, about: View.Input<M>, back: View.Input<M> = null) =>
    h.div
      .class('settingText')
      .children(
        h.div.class('settingName').children(name, back),
        h.p.class('settingAbout').children(about),
      );

  const drawSetting = (
    setting: Setting,
    { name, about, control }: { name: string; about: View.Input<M>; control: View.Input<M> },
  ) => {
    const label = 'Put back ' + name;

    const back =
      choices[setting] === defaultChoices[setting]
        ? null
        : button(h, 'icon', settings.restored(setting, { [setting]: defaultChoices[setting] }))
            .class('settingBack')
            .attr('aria-label', label)
            .attrs(tip('Put back to the default'))
            .children(drawIcon(icons.reset));

    return h.div.class('setting').children(drawText(name, about, back), control);
  };

  const drawField = (setting: 'font' | 'hide' | 'hideEverywhere', label: string) =>
    Input(h, {
      props: { value: choices[setting] },
      onUpdate: ({ value }) => settings.changed({ [setting]: value }),
    })
      .class('settingField')
      .attr('id', controlOf(setting))
      .attr('type', 'text')
      .attr('aria-label', label)
      .attr('autocomplete', 'off')
      .attr('autocapitalize', 'off')
      .attr('spellcheck', 'false');

  const drawFont = () => {
    const { lacksFont, fonts } = settings;
    const missing = `Not found, or without Latin letters, so ${ownFont} is used.`;
    const about = lacksFont ? missing : 'Any font on this computer.';

    const field = drawField('font', 'Font')
      .attr('aria-description', about)
      .attr('placeholder', ownFont)
      .attr('list', fontList)
      .on('focus', settings.focusedFont);

    const warning = h.span.class('settingProblem').children(missing);
    const shown = lacksFont ? warning : about;
    const suggestions = fonts.map((name) => h.option.attr('value', name));
    const list = h.datalist.attr('id', fontList).children(suggestions);

    return drawSetting('font', { name: 'Font', about: shown, control: [field, list] });
  };

  const drawPatterns = (setting: 'hide' | 'hideEverywhere', name: string, about: string) => {
    const control = drawField(setting, 'Hide files, ' + name)
      .attr('aria-description', about)
      .attr('placeholder', '*.snap, docs/');

    return drawSetting(setting, { name, about, control });
  };

  const describeEffect = (place: 'lagottoFile' | 'everywhere') =>
    passed.includes(place)
      ? ' Its files show until you reload.'
      : ' Hides ' + plural(hiddenBy[place], 'file') + ' here.';

  const drawLagottoFile = () => {
    if (!lagottoFile) {
      return h.div
        .class('setting')
        .children(drawText('For everyone', 'There is no lagotto.json on ' + base + '.'));
    }

    const { hide, problem: fault } = lagottoFile;
    const patterns = hide.map((pattern) => plainText(pattern, patternLength));

    const wrong = fault === undefined ? null : h.span.class('settingProblem').children(fault);

    const shared =
      patterns.length > 0
        ? h.code.class('settingShared').children(listPatterns(patterns))
        : h.span.class('settingAbout').children('Hides nothing');

    const about =
      'From lagotto.json on ' +
      base +
      '. Changes count once they are merged.' +
      (patterns.length > 0 ? describeEffect('lagottoFile') : '');

    return h.div.class('setting').children(drawText('For everyone', [about, wrong]), shared);
  };

  const drawGroup = (heading: string, content: View.Content<M>) =>
    h.section
      .class('settingsGroup')
      .children(h.h2.class('settingsHeading').children(heading), content);

  const drawCard = (heading: string, rows: View.Children<M, never>) =>
    drawGroup(heading, h.div.class('settingsCard').children(rows));

  const everywhere =
    syntax + '.' + (choices.hideEverywhere === '' ? '' : describeEffect('everywhere'));

  const drawPage = {
    appearance: () => [
      drawCard('Code', [
        drawFont(),
        drawSetting('textSize', {
          name: 'Text size',
          about: 'The height of a line follows.',
          control: numberField(h, {
            id: controlOf('textSize'),
            label: 'Text size',
            value: choices.textSize,
            ...textSizes,
            changed: (textSize) => settings.changed({ textSize }),
          }),
        }),
        drawSetting('tabWidth', {
          name: 'Tab width',
          about: 'How wide a tab looks. Copied text keeps the tab.',
          control: select(h, {
            id: controlOf('tabWidth'),
            label: 'Tab width',
            value: choices.tabWidth,
            options: TabWidth.literals.map((width) => [width, String(width)]),
            picked: (tabWidth) => settings.changed({ tabWidth }),
          }),
        }),
        drawSetting('syntaxTheme', {
          name: 'Syntax theme',
          about: 'Each has a light and a dark version.',
          control: select(h, {
            id: controlOf('syntaxTheme'),
            label: 'Syntax theme',
            value: choices.syntaxTheme,
            options: SyntaxTheme.literals.map((theme) => [theme, themeNames[theme]]),
            picked: (syntaxTheme) => settings.changed({ syntaxTheme }),
          }),
        }),
      ]),
      drawGroup('Preview', codePreview(h, choices)),
    ],
    diff: () => [
      drawCard('Reading', [
        drawSetting('layout', {
          name: 'Layout',
          about: 'Automatic picks side by side when there is room.',
          control: select(h, {
            id: controlOf('layout'),
            label: 'Layout',
            value: choices.layout,
            options: layouts,
            picked: (layout) => settings.changed({ layout }),
          }),
        }),
        drawSetting('wrap', {
          name: wrapName,
          about: 'Continue long lines on the next row.',
          control: switchControl(h, {
            id: controlOf('wrap'),
            label: wrapName,
            on: choices.wrap,
            turned: (wrap) => settings.changed({ wrap }),
          }),
        }),
        drawSetting('hideWhitespace', {
          name: whitespaceName,
          about: 'Only in languages that ignore them. A file says so when it hides some.',
          control: switchControl(h, {
            id: controlOf('hideWhitespace'),
            label: whitespaceName,
            on: choices.hideWhitespace,
            turned: (hideWhitespace) => settings.changed({ hideWhitespace }),
          }),
        }),
      ]),
      drawCard('Markdown', [
        drawSetting('markdown', {
          name: 'Open Markdown as',
          about: 'Counts after a reload. You can still switch in each file.',
          control: select(h, {
            id: controlOf('markdown'),
            label: 'Open Markdown as',
            value: choices.markdown,
            options: [
              ['rendered', 'Rendered'],
              ['source', 'Source'],
            ],
            picked: (markdown) => settings.changed({ markdown }),
          }),
        }),
      ]),
    ],
    files: () => [
      drawCard('Hide files', [
        drawPatterns('hideEverywhere', 'In all repositories', everywhere),
        drawPatterns('hide', 'In this repository', 'Only for you. Also in the filter menu.'),
        drawLagottoFile(),
      ]),
    ],
  };

  const drawTab = ({ page: other, name, icon }: (typeof pages)[number]) => {
    const isCurrent = other === page;
    const current = isCurrent ? 'page' : undefined;
    const first = isCurrent ? '' : undefined;

    return plainButton(h, 'icon')
      .class('settingsPage')
      .on('click', settings.pickedPage(other))
      .attr('aria-current', current)
      .attr('autofocus', first)
      .children(drawIcon(icon), name);
  };

  const unsaved =
    open && problem !== undefined
      ? h.p.class('settingProblem', 'settingsUnsaved').attr('role', 'alert').children(problem)
      : null;

  const content =
    page === undefined
      ? null
      : [
          h.nav.class('settingsPages').attr('aria-label', 'Settings').children(pages.map(drawTab)),
          h.div.class('settingsContent').children(unsaved, drawPage[page]()),
          dialogFooter(h, []),
        ];

  return dialog(h, { label: 'Settings', open, closed: settings.closed })
    .class('settings')
    .children(content);
};
