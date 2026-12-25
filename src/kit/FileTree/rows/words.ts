import type { FileTreeRowDecoration } from '@pierre/trees';

import { icons } from '../../icons/icons.ts';
import { plural } from '../../plural.ts';
import type { TreeFile, Whitespace } from '../model.ts';

const iconSizes = { toDone: 14, putBack: 14, check: 12, changed: 12, off: 12, unread: 12 };

// Most files are modified, so those show nothing. An untracked file is new to the reviewer.
const letters: Readonly<Record<string, string>> = { M: '', '?': 'A' };

/** How many changed lines of a file are on screen. */
export const changedLines = (
  file: Pick<typeof TreeFile.Type, 'additions' | 'deletions' | 'quiet'>,
  index: number,
  { hideWhitespace, exposed }: Whitespace,
): number => {
  const isQuiet = hideWhitespace && !exposed.includes(index);
  const { additions, deletions } = (isQuiet ? file.quiet : undefined) ?? file;

  return additions + deletions;
};

/** What a row says about its file, in short for the eye and in words for a tooltip or a reader. */
export const describeRow = (
  {
    status,
    label,
    lines = 0,
    unread = false,
  }: Pick<typeof TreeFile.Type, 'status' | 'label'> & {
    readonly lines?: number;
    /** Whether it was cleared without reading it. */
    readonly unread?: boolean;
  },
  viewed: boolean,
  left?: number,
  outside = false,
): { text: string; words: string } => {
  const letter = letters[status] ?? status;
  const more = outside ? ' · Not in the filter' : '';

  if (left !== undefined && !viewed) {
    const text = (letter + ' ' + left + ' left').trimStart();

    return { text, words: label + ' · ' + plural(left, 'changed line') + ' not viewed' + more };
  }

  if (viewed) {
    return { text: letter, words: label + ' · Viewed' + more };
  }

  if (unread) {
    return { text: letter, words: label + ' · Not read' + more };
  }

  const changed = lines > 0 ? ' · ' + plural(lines, 'changed line') : '';

  return { text: letter, words: label + changed + more };
};

const treeDrawings = { ...icons, putBack: icons.undo };

const treeIcon = (name: keyof typeof iconSizes) =>
  `<symbol id="lagotto-${name}" viewBox="0 0 24 24"><path d="${treeDrawings[name]}" fill="none" ` +
  'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></symbol>';

export const treeIcons = {
  set: 'minimal' as const,
  spriteSheet:
    '<svg width="0" height="0">' +
    (['toDone', 'putBack', 'check', 'changed', 'off', 'unread'] as const).map(treeIcon).join('') +
    '</svg>',
};

export const leadingIcon = (
  name: keyof typeof iconSizes,
): Pick<Extract<FileTreeRowDecoration, { text: string }>, 'leadingIcon'> => {
  const size = iconSizes[name];

  return {
    leadingIcon: { name: 'lagotto-' + name, width: size, height: size, viewBox: '0 0 24 24' },
  };
};

/** Draws the letter apart, so that it stands out from what is beside it. */
export const decorateFile = (
  text: string,
  status: string,
  icon: 'check' | 'changed' | 'off' | 'unread' | undefined,
): FileTreeRowDecoration => {
  const leading = icon && leadingIcon(icon);
  const letter = letters[status] ?? status;
  const rest = { text: text.slice(letter.length).trimStart(), color: 'var(--color-text-quiet)' };

  // Beside an icon the letter takes its room even without one, so that the icons line up.
  return letter === '' && icon === undefined
    ? { text }
    : { text, ...leading, parts: [{ text: letter, color: 'inherit' }, rest] };
};

export const describeFolder = (
  files: number,
  holdsCurrent: boolean,
  selected = 0,
): { text: string; words: string } => {
  const text = plural(files, 'file');
  const current = holdsCurrent ? ', including the current file' : '';
  const some = selected > 0 ? ' · ' + selected + ' selected' : '';

  return { text, words: text + current + some };
};
