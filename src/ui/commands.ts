import type { HtmlKeyboard } from 'effect/ui/html';

import { onMac as mac } from '../kit/keyboard/platform.ts';
import { tip } from '../kit/overlays/Tooltip.ts';

export interface Command {
  readonly name: string;
  readonly key: string;
  /** Pressed together with Ctrl, or with ⌘ on macOS. */
  readonly modified: boolean;
  readonly shifted?: boolean;
  /** Pressed together with Ctrl on macOS too, where ⌘ with this key means something else. */
  readonly control?: boolean;
  /** Pressed two times in a row. */
  readonly twice?: boolean;
}

export const onlyName = 'Show only this file';
export const commentsName = 'Show comments';
export const reviewCommentName = 'Comment on whole review';
export const deleteCommentsName = 'Delete all comments';
export const openProjectName = 'Open project…';

export const projectSettingsName = 'Project settings';

export const removeProjectName = 'Remove from Lagotto';

export const copyBranchName = 'Copy branch name';
export const baseName = 'Compare with another branch';
export const besideWidthName = 'Resize diff';

/**
 * Every command with a hotkey, with a short name for the picture of the keyboard. The diff handles Copy itself, because only it knows the selection, and
 * Space and V, because they depend on what has the focus.
 */
export const commands = {
  menu: { name: 'Search commands', short: 'Search commands', key: 'k', modified: true },
  branches: { name: 'Go to branch', short: 'Go to branch', key: 'o', modified: true },
  files: { name: 'Go to file', short: 'Go to file', key: 'p', modified: true },
  sidebar: {
    name: 'Show or hide sidebar',
    short: 'Sidebar',
    key: 'b',
    modified: true,
    shifted: true,
  },
  beside: { name: 'Show or hide area beside diff', short: 'Area beside', key: 'b', modified: true },
  besideMenu: {
    name: 'Choose what shows beside diff',
    short: 'Choose beside',
    key: 'b',
    modified: false,
    shifted: false,
  },
  backInDiff: {
    name: 'Go back in diff',
    short: 'Go back in diff',
    key: 'Backspace',
    modified: false,
  },
  since: {
    name: 'Show only new edits, or whole branch',
    short: 'Only new edits',
    key: 'w',
    modified: false,
  },
  names: {
    name: 'Show definition and uses',
    short: 'Definition and uses',
    key: 'd',
    modified: false,
  },
  openBeside: { name: 'Open file beside diff', short: 'Open beside', key: 'o', modified: false },
  areaLeft: { name: 'Focus left', short: 'Focus left', key: 'h', modified: true },
  areaRight: { name: 'Focus right', short: 'Focus right', key: 'l', modified: true },
  settings: { name: 'Settings', short: 'Settings', key: ',', modified: true },
  search: { name: 'Search text in changes', short: 'Search text', key: 'f', modified: true },
  filterFiles: { name: 'Filter files', short: 'Filter files', key: '/', modified: false },
  nextChange: { name: 'Next change', short: 'Next change', key: 'j', modified: false },
  previousChange: { name: 'Previous change', short: 'Previous change', key: 'k', modified: false },
  nextFile: { name: 'Next file', short: 'Next file', key: 'j', modified: false, shifted: true },
  previousFile: {
    name: 'Previous file',
    short: 'Previous file',
    key: 'k',
    modified: false,
    shifted: true,
  },
  nextPlace: {
    name: 'Next place in list',
    short: 'Next in list',
    key: 'n',
    modified: false,
    shifted: false,
  },
  previousPlace: {
    name: 'Previous place in list',
    short: 'Previous in list',
    key: 'n',
    modified: false,
    shifted: true,
  },
  center: { name: 'Center change', short: 'Center', key: 'z', modified: false, twice: true },
  halfDown: {
    name: 'Half a page down',
    short: 'Half a page down',
    key: 'd',
    modified: false,
    control: true,
  },
  halfUp: {
    name: 'Half a page up',
    short: 'Half a page up',
    key: 'u',
    modified: false,
    control: true,
  },
  start: { name: 'Go to start', short: 'Start', key: 'g', modified: false, twice: true },
  end: { name: 'Go to end', short: 'End', key: 'g', modified: false, shifted: true },
  viewedChange: {
    name: 'Mark change or selected lines as viewed',
    short: 'Mark change as viewed',
    key: ' ',
    modified: false,
  },
  selectLines: { name: 'Select lines', short: 'Select lines', key: 'v', modified: false },
  viewed: { name: 'Mark file as viewed', short: 'File viewed', key: 'm', modified: false },
  fileComment: {
    name: 'Comment on file',
    short: 'Comment on file',
    key: 'c',
    modified: false,
    shifted: true,
  },
  comment: {
    name: 'Comment on change or selected lines',
    short: 'Comment',
    key: 'c',
    modified: false,
    shifted: false,
  },
  undo: { name: 'Undo', short: 'Undo', key: 'z', modified: true, shifted: false },
  redo: { name: 'Redo', short: 'Redo', key: 'z', modified: true, shifted: true },
  editor: { name: 'Open in editor', short: 'Open in editor', key: 'e', modified: false },
  queue: {
    name: 'Add file to queue, or move it back',
    short: 'In or out of queue',
    key: 'q',
    modified: false,
    shifted: false,
  },
  putOff: {
    name: 'Move file to end of queue',
    short: 'End of queue',
    key: 'q',
    modified: false,
    shifted: true,
  },
  load: { name: 'Load changes', short: 'Load changes', key: 'r', modified: false },
  copy: { name: 'Copy selection', short: 'Copy', key: 'c', modified: true, shifted: false },
  copyPlace: {
    name: 'Copy with place',
    short: 'Copy with place',
    key: 'y',
    modified: false,
    shifted: false,
  },
  copyComments: {
    name: 'Copy all comments',
    short: 'Copy all comments',
    key: 'y',
    modified: false,
    shifted: true,
  },
  keyboard: { name: 'Hotkeys on a keyboard', short: 'These keys', key: '?', modified: false },
} as const satisfies Record<string, Command & { readonly short: string }>;

/**
 * The browser's own key for reloading a page also loads changes, because losing your place would be
 * worse. No list or tooltip shows it.
 */
export const reloadKey = { ...commands.load, modified: true } as const satisfies Command;

export const redoWithY = { ...commands.redo, key: 'y', shifted: false } as const satisfies Command;

/**
 * One key for a mistake, as in Vim. Lists and tooltips show Ctrl+Z, which readers already know.
 */
export const undoLetter = {
  ...commands.undo,
  key: 'u',
  modified: false,
} as const satisfies Command;

export const keysOf = (
  { key, modified, shifted = false, control = false, twice = false }: Command,
  onMac: boolean = mac,
): readonly string[] => {
  const modifier = onMac ? '⌘' : 'Ctrl';
  const name = key === ' ' ? 'Space' : key;
  const written = name.length === 1 ? name.toUpperCase() : name;

  return [
    ...(modified ? [modifier] : []),
    ...(control ? ['Ctrl'] : []),
    ...(shifted ? ['Shift'] : []),
    ...(twice ? [written] : []),
    written,
  ];
};

export const commandTip = (command: Command): ReturnType<typeof tip> =>
  tip(command.name, undefined, keysOf(command));

/** Whether a command runs with a letter or a sign, which the reader can turn off. */
export const isOneLetter = ({ key, modified, control = false }: Command): boolean => {
  const isWritten = key.length === 1 && key !== ' ';

  return isWritten && !modified && !control;
};

const bothCases = (key: string) => Array.from(new Set([key, key.toUpperCase()]));

const isSign = (key: string) => key.length === 1 && key !== ' ' && bothCases(key).length === 1;

/**
 * Caps Lock changes the letter a key types, so match both. A key pressed together with a modifier
 * types nothing, so it works in a text field too.
 */
export const hotkey = <M>(
  { key, modified, shifted, control = false }: Command,
  message: M,
  {
    onMac = mac,
    whileModal = false,
    whileTyping = modified,
    whileHeld = false,
  }: {
    onMac?: boolean;
    whileModal?: boolean;
    whileTyping?: boolean;
    whileHeld?: boolean;
  } = {},
): readonly HtmlKeyboard.Shortcut<M>[] => {
  // With Ctrl or ⌘, only a command that names Shift needs it. A sign can need Shift to be typed.
  const isFree = shifted === undefined ? modified || isSign(key) : false;

  return Array.from(bothCases(key), (typed) => ({
    key: typed,
    message,
    ctrl: modified ? !onMac : control,
    meta: modified && onMac,
    // A letter with Shift is another key.
    ...(isFree ? {} : { shift: shifted ?? false }),
    whileTyping,
    whileModal,
    ...(whileHeld ? { repeat: true } : {}),
  }));
};

/**
 * Two letters in a row. What was started with the first one ends with any other letter, also with
 * Shift, so that a mistake does nothing. List these after the first letter with Shift.
 */
export const twoLetters = <M>(
  first: string,
  meanings: Readonly<Record<string, M>>,
  mistaken: M,
): readonly HtmlKeyboard.Sequence<M>[] => {
  const row = (second: string, message: M) =>
    bothCases(first).flatMap((one) =>
      bothCases(second).map((other) => ({ keys: [one, other] as const, message })),
    );

  const letters = Object.values<Command>(commands)
    .filter(isOneLetter)
    .map(({ key }) => key);

  const others = [...new Set([...letters, undoLetter.key])].filter((key) => !(key in meanings));

  return [
    ...Object.entries(meanings).flatMap(([key, message]) =>
      Array.from(row(key, message), (keys) => ({ ...keys, shift: false })),
    ),
    ...others.flatMap((key) => row(key, mistaken)),
  ];
};

/** The hotkeys that an open menu closes for, because they go on to another list or field. */
export const hotkeysPastMenu = <M>(
  pressed: (key: string) => M,
): readonly HtmlKeyboard.Shortcut<M>[] =>
  [commands.menu, commands.files, commands.search].flatMap((command) =>
    hotkey(command, pressed(command.key), { whileModal: true }),
  );
