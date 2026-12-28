import { Schema } from 'effect';
import type { View } from 'effect/ui';
import type { Html } from 'effect/ui/html';
import { Input } from 'effect/ui/kit';

import type { Bases } from '../../core/bases.ts';
import {
  CommentKey,
  defaultChoices,
  SyntaxTheme,
  TabWidth,
  textSizes,
} from '../../core/choices/choices.ts';
import type { ChoiceChanges, Choices } from '../../core/choices/choices.ts';
import { editorFault } from '../../core/editor/editor.ts';
import type { Hiding } from '../../core/hiddenFiles.ts';
import { listPatterns, patternsIn } from '../../core/pathPatterns/pathPatterns.ts';
import { plainText } from '../../core/plainText.ts';
import type { Repository, Review } from '../../core/review.ts';
import { button, plainButton } from '../../kit/controls/button.ts';
import { numberField } from '../../kit/controls/numberField.ts';
import { select } from '../../kit/controls/select.ts';
import { switchControl } from '../../kit/controls/switch.ts';
import { drawIcon } from '../../kit/icons/iconElement.ts';
import { icons } from '../../kit/icons/icons.ts';
import { dialog, dialogFooter } from '../../kit/overlays/dialog.ts';
import { tip } from '../../kit/overlays/Tooltip.ts';
import { plural } from '../../kit/plural.ts';
import { ownFont } from '../../kit/style/codeStyle.ts';
import { commands, keysOf, openProjectName, removeProjectName } from '../commands.ts';
import { syntax } from '../filterMenu.ts';
import type { HiddenBy } from '../hiding.ts';
import { layouts, oneFileName, renderedName, whitespaceName, wrapName } from '../ViewMenu.ts';
import { codePreview } from './codePreview.ts';
import { connectName, drawT3, followName } from './drawT3.ts';
import type { T3Connection } from './drawT3.ts';

export const Page = Schema.Literals(['appearance', 'diff', 'projects', 't3']);

/** The choices that have a place in Settings. */
export const Setting = Schema.Literals([
  'font',
  'textSize',
  'tabWidth',
  'syntaxTheme',
  'layout',
  'oneFile',
  'wrap',
  'hideWhitespace',
  'rendered',
  'editor',
  'commentKey',
  'letters',
  'hide',
  'projectName',
  'compareWith',
  't3',
  'followT3',
]);

type Setting = typeof Setting.Type;

interface SettingsDialog<M> {
  readonly open: boolean;
  /** Nothing before the dialog first opens. */
  readonly page: typeof Page.Type | undefined;
  /** The Git folder of the project whose page shows, or nothing for the list of all. */
  readonly scope: string | undefined;
  readonly repositories: readonly (typeof Repository.Type)[];
  readonly choices: typeof Choices.Type;
  /** Whether the font that the reader wants cannot draw code. */
  readonly lacksFont: boolean;
  /** The fonts to suggest, once they are known. */
  readonly fonts: readonly string[];
  readonly review: Pick<
    typeof Review.Type,
    'base' | 'defaultBase' | 'lagottoFile' | 'namedDefault'
  >;
  readonly hiddenBy: typeof HiddenBy.Type;
  readonly passed: Hiding['passed'];
  /** Why a choice is not saved. What the page says about it is out of reach while this is open. */
  readonly problem: string | undefined;
  /** What just happened to a project. */
  readonly notice: View.Input<M>;
  /** Asks for a folder, where that can be done. */
  readonly openedProject: M | undefined;
  readonly t3: typeof T3Connection.Type;
  readonly closed: M;
  readonly typedT3Code: (code: string) => M;
  readonly connectedT3: M;
  readonly disconnectedT3: M;
  readonly typedFollowCode: (code: string) => M;
  readonly turnedFollow: (isOn: boolean) => M;
  readonly focusedFont: M;
  /** The branches of the project on screen to suggest, once they are known. */
  readonly bases: typeof Bases.Type | undefined;
  readonly focusedBase: M;
  /** Says that the branch that the reader named was not there when the review loaded. */
  readonly missingBase: string | undefined;
  /** Takes a project off the list, by its Git folder. */
  readonly removed: (project: string) => M;
  readonly pickedPage: (page: typeof Page.Type) => M;
  readonly pickedScope: (scope: string | undefined) => M;
  readonly changed: (changes: typeof ChoiceChanges.Type) => M;
  readonly restored: (setting: Setting, changes: typeof ChoiceChanges.Type) => M;
}

const pages = [
  { page: 'appearance', name: 'Appearance', icon: icons.appearance },
  { page: 'diff', name: 'Diff', icon: icons.diff },
  { page: 'projects', name: 'Projects', icon: icons.folder },
  { page: 't3', name: 'T3', icon: icons.connection },
] as const;

/** The settings that have no command of their own, so that the command menu opens them here. */
export const foundSettings = {
  font: { name: 'Font', page: 'appearance' },
  textSize: { name: 'Text size', page: 'appearance' },
  tabWidth: { name: 'Tab width', page: 'appearance' },
  syntaxTheme: { name: 'Syntax theme', page: 'appearance' },
  commentKey: { name: 'Save a comment with', page: 'diff' },
  letters: { name: 'Letter keys', page: 'diff' },
  editor: { name: 'Editor command', page: 'diff' },
  hide: { name: 'Hide files', page: 'projects' },
  t3: { name: connectName, page: 't3' },
  followT3: { name: followName, page: 't3' },
} as const satisfies Partial<Record<Setting, { name: string; page: typeof Page.Type }>>;

export type FoundSetting = keyof typeof foundSettings;

export const controlOf = (setting: Setting): string => 'setting-' + setting;

const patternLength = 100;
const pathLength = 4096;
const nameLength = 100;

const themeNames: Record<typeof SyntaxTheme.Type, string> = {
  lagotto: 'Lagotto',
  github: 'GitHub',
  catppuccin: 'Catppuccin',
  gruvbox: 'Gruvbox',
  solarized: 'Solarized',
};

const commentKeyNames: Record<typeof CommentKey.Type, string> = {
  enter: 'Enter',
  shiftEnter: 'Shift+Enter',
};

const fontList = 'installed-fonts';
const baseList = 'known-branches';

const editorExamples = [
  ['Neovim in kitty', 'kitty nvim +{line} {file}'],
  ['VS Code', 'code --goto {file}:{line}'],
  ['Zed', 'zed {file}:{line}'],
  ['JetBrains', 'idea --line {line} {file}'],
] as const;

export const settingsDialog = <M>(h: Html.H<M>, settings: SettingsDialog<M>): View.Content<M> => {
  const { open, page, choices, review, hiddenBy, passed, problem } = settings;
  const { lagottoFile, defaultBase: base = review.base } = review;
  const nextKey = keysOf(commands.nextChange).join('+');
  const menuKey = keysOf(commands.menu).join('+');
  const fileKeys = choices.letters ? [commands.nextFile, commands.previousFile] : [];
  const goOn = [...fileKeys.map((command) => keysOf(command).join('+') + ' or '), 'Space'].join('');

  const drawText = (name: string, about: View.Input<M>, back: View.Input<M> = null) =>
    h.div
      .class('settingText')
      .children(
        h.div.class('settingName').children(name, back),
        h.p.class('settingAbout').children(about),
      );

  const drawRow = (
    setting: Setting,
    {
      name,
      about,
      control,
      back,
    }: {
      name: string;
      about: View.Input<M>;
      control: View.Input<M>;
      /** What puts back the default, when it is not chosen already. */
      back: typeof ChoiceChanges.Type | undefined;
    },
  ) => {
    const reset =
      back &&
      button(h, 'icon', settings.restored(setting, back))
        .class('settingBack')
        .attr('aria-label', 'Put back ' + name)
        .attrs(tip('Put back to the default'))
        .children(drawIcon(h, icons.reset));

    return h.div.class('setting').children(drawText(name, about, reset ?? null), control);
  };

  const drawSetting = (
    setting: Exclude<Setting, 'hide' | 'projectName' | 'compareWith' | 't3' | 'followT3'>,
    row: { name: string; about: View.Input<M>; control: View.Input<M> },
  ) => {
    const usual = defaultChoices[setting];
    const back = choices[setting] === usual ? undefined : { [setting]: usual };

    return drawRow(setting, { ...row, back });
  };

  const drawField = (
    setting: 'font' | 'editor' | 'hide' | 'projectName' | 'compareWith',
    field: {
      label: string;
      value: string;
      changes: (value: string) => typeof ChoiceChanges.Type;
    },
  ) =>
    Input(h, {
      props: { value: field.value },
      onUpdate: ({ value }) => settings.changed(field.changes(value)),
    })
      .class('settingField')
      .attr('id', controlOf(setting))
      .attr('type', 'text')
      .attr('aria-label', field.label)
      .attr('autocomplete', 'off')
      .attr('autocapitalize', 'off')
      .attr('spellcheck', 'false');

  const drawFont = () => {
    const { lacksFont, fonts } = settings;
    const missing = `Not found, or without Latin letters, so ${ownFont} is used.`;
    const about = lacksFont ? missing : 'Any font on this computer.';

    const field = drawField('font', {
      label: foundSettings.font.name,
      value: choices.font,
      changes: (font) => ({ font }),
    })
      .attr('aria-description', about)
      .attr('placeholder', ownFont)
      .attr('list', fontList)
      .on('focus', settings.focusedFont);

    const warning = h.span.class('settingProblem').children(missing);
    const shown = lacksFont ? warning : about;
    const suggestions = fonts.map((name) => h.option.attr('value', name));
    const list = h.datalist.attr('id', fontList).children(suggestions);

    return drawSetting('font', {
      name: foundSettings.font.name,
      about: shown,
      control: [field, list],
    });
  };

  const drawEditor = () => {
    const { name } = foundSettings.editor;
    const fault = choices.editor === '' ? undefined : editorFault(choices.editor);

    const about =
      'Opens a file for “Open in editor”, with {file} and {line} filled in. Neovim, Vim and the like need a ' +
      'terminal in front.';

    const field = drawField('editor', {
      label: name,
      value: choices.editor,
      changes: (editor) => ({ editor }),
    }).attr('aria-description', fault ?? about);

    const wrong =
      fault === undefined ? null : h.span.class('settingProblem', 'settingAbout').children(fault);

    const examples = editorExamples.flatMap(([editor, command]) => [
      h.dt.children(editor),
      h.dd.children(h.code.children(command)),
    ]);

    return drawSetting('editor', {
      name,
      about,
      control: [field, wrong, h.dl.class('settingExamples').children(examples)],
    }).class('settingWide');
  };

  const scope = settings.repositories.find(({ folder }) => folder === settings.scope);

  const describeEffect = (place: 'lagottoFile' | 'everywhere') =>
    passed.includes(place)
      ? ' Its files show until you reload.'
      : ' Hides ' + plural(hiddenBy[place], 'file') + ' here.';

  const drawShared = (patterns: readonly string[]) => {
    const written = patterns.map((pattern) => plainText(pattern, patternLength));

    return patterns.length > 0
      ? h.code.class('settingShared').children(listPatterns(written))
      : h.span.class('settingAbout').children('Hides nothing');
  };

  const drawLagottoFile = () => {
    if (!lagottoFile || scope?.current !== true) {
      return null;
    }

    const { hide, problem: fault } = lagottoFile;
    const wrong = fault === undefined ? null : h.span.class('settingProblem').children(fault);

    const about =
      'From lagotto.json on ' +
      base +
      '. Changes count once they are merged.' +
      (hide.length > 0 ? describeEffect('lagottoFile') : '');

    return h.div
      .class('setting')
      .children(drawText('Shared with the team', [about, wrong]), drawShared(hide));
  };

  const drawGroup = (heading: string, content: View.Content<M>) =>
    h.section
      .class('settingsGroup')
      .children(h.h2.class('settingsHeading').children(heading), content);

  const drawCard = (heading: string, rows: View.Children<M, never>) =>
    drawGroup(heading, h.div.class('settingsCard').children(rows));

  const drawEverywhere = () => {
    const patterns = patternsIn(choices.hideEverywhere);

    if (!scope || patterns.length === 0) {
      return null;
    }

    const about =
      'Change it under All projects.' + (scope.current ? describeEffect('everywhere') : '');

    return h.div
      .class('setting')
      .children(drawText('From all projects', about), drawShared(patterns));
  };

  const hideIn = () => {
    if (!scope) {
      const effect = choices.hideEverywhere === '' ? '' : describeEffect('everywhere');

      return {
        value: choices.hideEverywhere,
        about: syntax + '.' + effect,
        changes: (hideEverywhere: string) => ({ hideEverywhere }),
      };
    }

    const { folder, current } = scope;

    return current
      ? {
          value: choices.hide,
          about: 'Only for you. Also in the filter menu.',
          changes: (hide: string) => ({ hide }),
        }
      : {
          value: choices.elsewhere[folder] ?? '',
          about: 'Only for you.',
          changes: (hide: string) => ({ elsewhere: { [folder]: hide } }),
        };
  };

  const drawHide = () => {
    const { value, about, changes } = hideIn();
    const place = scope?.name ?? 'all projects';

    const control = drawField('hide', { label: 'Hide files in ' + place, value, changes })
      .attr('aria-description', about)
      .attr('placeholder', '*.snap, docs/');

    const back = value === '' ? undefined : changes('');

    return drawRow('hide', { name: foundSettings.hide.name, about, control, back });
  };

  const isShared = ({ name, folder }: typeof Repository.Type) =>
    settings.repositories.some((other) => other.name === name && other.folder !== folder);

  const drawProjectRow = (project: typeof Repository.Type) =>
    button(h, 'row', settings.pickedScope(project.folder))
      .class('settingsProject')
      .attr('data-project', project.folder)
      .children(
        h.span.class('settingsProjectName').children(project.name),
        ' ',
        h.span.class('settingsPlace').children(plainText(project.path, pathLength)),
        drawIcon(h, icons.next),
      );

  const drawProjects = () => {
    const { repositories, openedProject } = settings;

    const adding =
      openedProject === undefined
        ? null
        : button(h, 'row', openedProject)
            .class('settingsProject')
            .children(h.span.class('settingsAdding').children(openProjectName));

    const rows = [...repositories.map(drawProjectRow), adding];

    return repositories.length === 0 && adding === null
      ? null
      : drawGroup('Projects', h.div.class('settingsProjects').children(rows));
  };

  const drawName = ({ folder, name, folderName = name }: typeof Repository.Type) => {
    const value = choices.names[folder] ?? '';
    const about = 'Only in Lagotto. Empty for the name of the folder.';
    const changes = (given: string) => ({ names: { [folder]: given } });

    const control = drawField('projectName', { label: 'Name of the project', value, changes })
      .attr('aria-description', about)
      .attr('maxlength', String(nameLength))
      .attr('placeholder', folderName);

    const back = value === '' ? undefined : changes('');

    return drawRow('projectName', { name: 'Name', about, control, back });
  };

  const suggestBases = (field: ReturnType<typeof drawField>) => {
    const { bases, focusedBase } = settings;
    const parent = bases?.parent === undefined ? [] : [bases.parent.name];
    const known = bases ? [bases.default.name, ...parent, ...bases.others] : [];
    const suggestions = known.map((name) => h.option.attr('value', name));

    return [
      field.attr('list', baseList).on('focus', focusedBase),
      h.datalist.attr('id', baseList).children(suggestions),
    ];
  };

  const drawCompare = ({ folder, current }: typeof Repository.Type) => {
    const value = choices.compareWith[folder] ?? '';
    const changes = (branch: string) => ({ compareWith: { [folder]: branch } });
    const isAsLoaded = current && value.trim() === (review.namedDefault?.name ?? '');
    const missing = isAsLoaded ? settings.missingBase : undefined;
    const now = isAsLoaded ? ' It is ' + base + ' now.' : '';

    const about =
      'The branch that counts as the default one, for branches without a base of their own. Empty ' +
      'to let Lagotto find it.' +
      now;

    const field = drawField('compareWith', { label: 'Compare with', value, changes })
      .attr('aria-description', missing ?? about)
      .attr('placeholder', 'Automatic');

    const control = current ? suggestBases(field) : field;
    const back = value === '' ? undefined : changes('');

    const shown = missing === undefined ? about : h.span.class('settingProblem').children(missing);

    return drawRow('compareWith', { name: 'Compare with', about: shown, control, back });
  };

  const drawProject = (project: typeof Repository.Type) => {
    const { name, path } = project;
    const place = plainText(path, pathLength);
    const title = isShared(project) ? name + ' in ' + place : name;

    const wayBack = plainButton(h, 'link')
      .on('click', settings.pickedScope(undefined))
      .class('settingsBack')
      .attr('aria-label', 'All projects')
      .children('Projects');

    const folder = h.code.class('settingShared').children(place);
    const says = 'Its folder, marks and comments stay. Open the project again to bring it back.';

    const remove = button(h, 'small', settings.removed(project.folder))
      .class('settingButton')
      .attr('aria-label', removeProjectName)
      .children('Remove');

    return [
      h.div
        .class('settingsTrail')
        .children(
          wayBack,
          h.span.attr('aria-hidden', 'true').children('/'),
          h.h2.class('settingsTitle').children(title),
        ),
      h.div
        .class('settingsCard')
        .children(
          drawName(project),
          h.div
            .class('setting')
            .children(drawText('Folder', 'Where the project is on this computer.'), folder),
          drawCompare(project),
          drawHide(),
          drawEverywhere(),
          drawLagottoFile(),
          h.div.class('setting').children(drawText(removeProjectName, says), remove),
        ),
    ];
  };

  const drawPage = {
    appearance: () => [
      drawCard('Code', [
        drawFont(),
        drawSetting('textSize', {
          name: foundSettings.textSize.name,
          about: 'The height of a line follows.',
          control: numberField(h, {
            id: controlOf('textSize'),
            label: foundSettings.textSize.name,
            value: choices.textSize,
            ...textSizes,
            changed: (textSize) => settings.changed({ textSize }),
          }),
        }),
        drawSetting('tabWidth', {
          name: foundSettings.tabWidth.name,
          about: 'How wide a tab looks. Copied text keeps the tab.',
          control: select(h, {
            id: controlOf('tabWidth'),
            label: foundSettings.tabWidth.name,
            value: choices.tabWidth,
            options: TabWidth.literals.map((width) => [width, String(width)]),
            picked: (tabWidth) => settings.changed({ tabWidth }),
          }),
        }),
        drawSetting('syntaxTheme', {
          name: foundSettings.syntaxTheme.name,
          about: 'Each has a light and a dark version.',
          control: select(h, {
            id: controlOf('syntaxTheme'),
            label: foundSettings.syntaxTheme.name,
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
        drawSetting('oneFile', {
          name: oneFileName,
          about: `Show each file alone. Go on with ${goOn}.`,
          control: switchControl(h, {
            id: controlOf('oneFile'),
            label: oneFileName,
            on: choices.oneFile,
            turned: (oneFile) => settings.changed({ oneFile }),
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
      drawCard('Keyboard', [
        drawSetting('letters', {
          name: foundSettings.letters.name,
          about:
            `Run commands with one key, such as ${nextKey} for the next ` +
            'change. Turn them off when speech input presses keys by accident. ' +
            `${menuKey} still has every command.`,
          control: switchControl(h, {
            id: controlOf('letters'),
            label: foundSettings.letters.name,
            on: choices.letters,
            turned: (letters) => settings.changed({ letters }),
          }),
        }),
      ]),
      drawCard('Comments', [
        drawSetting('commentKey', {
          name: foundSettings.commentKey.name,
          about: 'The other one starts a new line.',
          control: select(h, {
            id: controlOf('commentKey'),
            label: foundSettings.commentKey.name,
            value: choices.commentKey,
            options: CommentKey.literals.map((key) => [key, commentKeyNames[key]]),
            picked: (commentKey) => settings.changed({ commentKey }),
          }),
        }),
      ]),
      drawCard('Markdown and SVG', [
        drawSetting('rendered', {
          name: renderedName,
          about: 'Counts after a reload. You can still switch in each file.',
          control: switchControl(h, {
            id: controlOf('rendered'),
            label: renderedName,
            on: choices.rendered,
            turned: (rendered) => settings.changed({ rendered }),
          }),
        }),
      ]),
      drawCard('Editor', [drawEditor()]),
    ],
    projects: () =>
      scope ? drawProject(scope) : [drawCard('All projects', [drawHide()]), drawProjects()],
    t3: () =>
      drawT3(h, {
        ...settings.t3,
        id: controlOf('t3'),
        typedCode: settings.typedT3Code,
        connected: settings.connectedT3,
        disconnected: settings.disconnectedT3,
        followId: controlOf('followT3'),
        typedFollowCode: settings.typedFollowCode,
        turnedFollow: settings.turnedFollow,
      }),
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
      .children(drawIcon(h, icon), name);
  };

  const unsaved =
    open && problem !== undefined
      ? h.p.class('settingProblem', 'settingsUnsaved').attr('role', 'alert').children(problem)
      : null;

  const { notice } = settings;
  const said = notice === null ? null : h.div.class('settingsNotice').children(notice);

  const content =
    page === undefined
      ? null
      : [
          h.nav.class('settingsPages').attr('aria-label', 'Settings').children(pages.map(drawTab)),
          h.div.class('settingsContent').children(unsaved, said, drawPage[page]()),
          dialogFooter(h, []),
        ];

  return dialog(h, { label: 'Settings', open, closed: settings.closed })
    .class('settings')
    .children(content);
};
