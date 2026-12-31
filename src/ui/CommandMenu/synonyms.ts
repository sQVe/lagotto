import type { Grouping, Layout } from '../../core/choices/choices.ts';
import type { Group } from '../../core/fileGroups.ts';
import type { commands } from '../commands.ts';
import type { FoundSetting } from '../settingsDialog/settingsDialog.ts';

/** Other words that people use for a command, with a comma between them. */
type Synonyms = string;

export const hotkeySynonyms: Record<keyof typeof commands, Synonyms> = {
  menu: 'command palette, commands, actions, run command',
  branches: 'switch branch, checkout, worktree, change branch, previous branch, recent branches',
  files:
    'open file, jump, quick open, navigate, find filename, pick file, switch file, fuzzy search, locate, file picker',
  sidebar:
    'toggle panel, file tree, file list, left pane, navigation, explorer, close sidebar, open sidebar, more room, wide diff',
  beside:
    'side panel, right panel, second pane, split, evidence, toggle panel, right side, two windows',
  besideMenu:
    'pick panel, switch panel, list of panels, tabs, last search, last file, last definition',
  backInDiff: 'return, previous place, jump back, undo jump, where I was, last position',
  since:
    'since last load, what changed, agent changes, latest edits, compare versions, previous version, after feedback, only new, delta, follow up',
  names:
    'go to definition, find references, usages, where is this used, callers, jump to, peek, symbol, declaration, who calls',
  openBeside: 'side by side, split, second file, open right, two files, compare files, panel',
  areaLeft: 'focus left, move left, previous pane, switch pane, go back to diff',
  areaRight: 'focus right, move right, next pane, side panel, switch pane',
  keyboard: 'picture of keys, keyboard map, key map, keyboard layout, cheat sheet, help',
  settings:
    'preferences, options, configure, configuration, customize, appearance, defaults, personalize, application settings',
  search:
    'find, grep, look for, search code, contents, match, locate string, search diff, find words',
  filterFiles:
    'search files, search file names, narrow list, find in tree, filter by name, filter tree, filter field',
  nextChange:
    'next hunk, jump forward, following edit, next difference, down, next block, modified lines, next section, next patch',
  previousChange:
    'previous hunk, jump back, prior edit, previous difference, up, previous block, modified lines, previous section, last patch',
  nextFile: 'following file, move forward, skip file, down file, next document, advance, next path',
  previousFile:
    'last file, go back, move up, prior file, previous document, backward, previous path',
  nextPlace:
    'quickfix, next result, next match, next use, next reference, next comment, cnext, following result',
  previousPlace:
    'quickfix, previous result, previous match, previous use, previous reference, previous comment, cprevious',
  center: 'middle, center hunk, center screen, centre, zz, focus change, scroll to change',
  halfDown: 'scroll down, page down, screen down, move down, further',
  halfUp: 'scroll up, page up, screen up, move up',
  start: 'top, beginning, first line, home, scroll to top, jump to top',
  end: 'bottom, last line, finish, scroll to bottom, jump to bottom',
  viewed: 'reviewed, read, done, finished, checked, seen, complete',
  queue: 'read first, prioritize, priority, important, start with, put on top, move up list',
  putOff: 'put off, later, postpone, defer, snooze, delay, not now, come back',
  viewedChange:
    'reviewed selection, read lines, done selection, finished block, checked lines, seen lines, selected code, review range, partially reviewed',
  selectLines:
    'visual mode, visual line, highlight lines, choose lines, pick lines, line by line, range, cursor, part of change',
  fileComment: 'whole file, file note, feedback',
  comment:
    'note, annotate, remark, write feedback, add comment, review comment, leave note, message, ask question, reply',
  redo: 'again, repeat, restore',
  undo: 'undo clear, restore cleared, undo delete, restore comment, bring back, recover, revert deletion, get back, undelete, removed comment, return note',
  editor:
    'ide, external editor, vim, neovim, vscode, zed, emacs, jetbrains, edit file, launch, open externally',
  load: 'reload, refresh, update, sync, fetch latest, new edits, newer files, read again, out of date, stale',
  copy: 'clipboard, copy text, selected lines, copy code, highlighted text, copy snippet, copy range, copy diff',
  copyPlace:
    'yank, copy path, copy line number, copy reference, ask agent, clipboard, path and code, quote code, context',
  copyComments:
    'yank all, copy feedback, copy review, export comments, hand over, clipboard, send comments, all notes',
};

const kindSynonyms: Record<typeof Group.Type, Synonyms> = {
  code: 'source, implementation, program, logic, production, scripts, source files, only code, application, programming',
  tests:
    'specs, unit tests, integration, fixtures, snapshots, mocks, e2e, testing, only tests, test files',
  docs: 'documentation, markdown, readme, guides, text files, changelog, manual, only docs, md, license',
  config:
    'configuration, settings files, dotfiles, yaml, json, toml, environment, build files, only config, dockerfile',
  assets:
    'images, pictures, photos, icons, media, videos, audio, sounds, fonts, attachments, binary files, png, svg, only assets',
  generated:
    'autogenerated, machine generated, lockfiles, lock files, minified, source maps, generated files, build output, auto generated, only generated',
};

const byKind = new Map<string, Synonyms>(Object.entries(kindSynonyms));

export const synonymsOfKind = (name: string): Synonyms => byKind.get(name.toLowerCase()) ?? '';

export const groupingSynonyms: Record<typeof Grouping.Type, Synonyms> = {
  folder:
    'directory, path, tree, hierarchy, nested, organize folders, sort directory, folder structure, project structure, directories',
  kind: 'type, category, classify, organize types, sort categories, file groups, separate tests, group similar, file classification',
};

export const layoutSynonyms: Record<typeof Layout.Type, Synonyms> = {
  automatic:
    'auto, adaptive, responsive, fit window, screen width, choose layout, switch automatically, available space, default layout, resize',
  split:
    'split, two columns, horizontal, left right, parallel, old new, before after, dual pane, compare versions, split view',
  connected:
    'ribbons, bands, curves, no gaps, without empty lines, joined, linked sides, two columns, natural, diffbandit, intellij',
  unified:
    'inline, single column, one pane, combined, stacked, vertical, together, single view, interleaved, one column',
};

export const settingSynonyms: Record<FoundSetting, Synonyms> = {
  font: 'typeface, font family, monospace, code font, text style, lettering, typography, change font, editor font',
  textSize:
    'font size, zoom, bigger, smaller, increase text, decrease text, large letters, tiny, enlarge, readability',
  tabWidth:
    'indentation, tab size, spaces, indent width, tab stops, number spaces, tabs, indent size, tab spacing',
  syntaxTheme:
    'colors, colours, highlighting, color scheme, dark mode, light mode, code colors, palette, syntax highlighting, contrast',
  commentKey:
    'enter, shift enter, return key, new line, submit comment, send comment, finish comment, comment hotkey, comment shortcut, line break',
  editor:
    'ide, external editor, vim, neovim, vscode, zed, emacs, jetbrains, choose editor, terminal, program',
  letters:
    'single key, one key, disable hotkeys, disable shortcuts, turn off keys, speech input, dictation, voice control, accessibility, vim, wcag',
  hide: 'ignore files, exclude, glob, wildcard, gitignore, pattern, skip files, omit paths, filter out, hide extension, mask files',
};

export const synonyms = {
  base: 'base branch, parent branch, stacked, target branch, diff against, merge base, change base, switch base, compare to, against main',
  besideWidth: 'resize, wider, narrower, two thirds, half, panel size, more room',
  notViewed: 'unread, unviewed, unseen, unreviewed',
  unreview: 'unqueue, remove from queue, not important, take off list, deprioritize',
  clear: 'skip remaining, dismiss, archive, not interested, ignore others, finish without reading',
  comments: 'all comments, feedback, list comments, notes, copy comments, review comments, remarks',
  reviewComment: 'general feedback, summary, review note',
  deleteComments:
    'clear comments, remove comments, discard feedback, erase notes, wipe, empty, start over',
  copyBranch: 'current branch, git branch, checkout, clipboard, branch to clipboard',
  projectSettings:
    'repository settings, repo options, configure project, project preferences, hide files here',
  openProject: 'add project, folder, repository, repo, new project, clone',
  putBack: 'restore unread, reopen, return to files, unarchive',
  showAll:
    'clear filter, reset filter, remove filter, stop filtering, unhide files, show hidden files',
  showOnly:
    'isolate, focus current, hide others, selected file, just this, exclude others, current file, alone, single path',
  oneFile:
    'single file, focus mode, individual files, separate files, file mode, continuous scrolling, all files, multiple files, single diff, review individually',
  wrap: 'word wrap, wordwrap, soft wrap, horizontal scrolling, fit width, break lines, overflow, off screen, cut off, truncate, wide lines',
  whitespace:
    'ignore spaces, indentation, tabs, formatting, trailing spaces, blank lines, ignore whitespace, spacing, white space, indent changes',
  rendered:
    'markdown, svg, preview, render, formatted, raw source, images, graphics, readme, vector, md, visual preview',
  whole:
    'expand code, unfold code, full file, entire file, all lines, unchanged lines, context, hidden lines, fold code',
  view: 'markdown, svg, preview, rendered, render, raw, code, formatted, this file',
  collapseFiles:
    'fold files, close files, hide diffs, minimize files, hide code, headers only, fold changes, shrink files, close everything, hide contents',
  expandFiles:
    'unfold files, open files, show diffs, reveal files, show code, show contents, unfold changes, open everything, expand diffs',
  collapseFolders:
    'fold tree, close directories, shrink tree, close folders, hide children, fold folders, collapse tree, minimize sidebar tree',
  expandFolders:
    'unfold tree, open directories, open folders, show children, unfold folders, expand tree, reveal paths, open tree',
  hotkeys:
    'keyboard shortcuts, keybindings, key bindings, keys, shortcut list, cheat sheet, keymap, keyboard commands, key combinations, help',
} satisfies Record<string, Synonyms>;
