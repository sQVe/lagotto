# ADR 0021: Draw right-click menus in the window

**Date**: 2026-12-22\
**Status**: Accepted

## Context

Reviewers want to act on a file, a selection or the branch where they see it. Those places are file
headers, tree rows inside Pierre’s shadow DOM, the diff and the sidebar. Lagotto also runs in a
browser during development, where Electron’s native menus do not exist.

## Decision

Draw one right-click menu in the window with Effect UI’s menu. An element says which menu it opens
through data attributes, as it does for [the tooltip](./0019-shared-tooltip.md).

Offer only actions that apply to what was clicked, and open no menu where none do. Never hide
anything in this menu alone. What it copies is also on screen, apart from the folder of the review,
a file also collapses from its header, and the command menu has what else can be done with a file.

Write what the actions of a file are for, such as Copy or Review, in a narrow column beside them.
The reader finds one of a few words first, and then one of two or three actions. An action leaves
out the word that its group already says, and screen readers still get its full name. Short menus
only get space between their groups. The rows of these menus have no icons, because the words in the
column do that job.

Show the hotkey of every action that has one. In an open menu, that letter marks its row, so a
reader who tries the key they see gets the action beside it. Any other letter marks the first row
whose short or full name starts with it, so “copy” still finds Path. Nothing runs before Enter,
because the letters of a word are typed fast and the first one can already be a hotkey. Letters that
mean a dimmed row mark it, so that Enter does nothing instead of running the row marked before. The
list of what can be beside the diff is the exception: a letter opens its row at once. That list has
only icons, so there is no word to type.

Open the menu of the current file with M too, at its header, so that a reader who keeps their hands
on the keyboard gets the same menu as with the mouse. The menu key asks for the focus to be in the
header first. A letter pressed right after M waits for the menu, because it would otherwise run in
the review and could mark the file as viewed. When the menu closes, the reader is where they were. A
pointer that lies still marks no row, because Enter would then run what the reader never chose.

Copy the path of a file from the root of the disk, because readers paste it into programs that do
not start in the folder of the review. Offer no second path from that folder, because it is seldom
what they want. Y still copies it, with the lines, to ask about code.

Leave text fields to the system’s own menu, because it knows the spelling suggestions and the
clipboard. A browser shows one by itself. In the desktop app the main process opens it, with
suggestions, Cut, Copy and Paste. Everything else without a menu of ours has none there.

## Consequences

Menus match the theme and work the same in the browser and in Electron. We place the menu and return
the focus ourselves, because no single element is its trigger.

The column makes the menu of a file wider and much shorter than headings would. A hotkey takes one
more key, Enter, while a menu is open. Effect UI’s menu searches one name for each row, so we find
the row for typed letters ourselves.

## Alternatives considered

Electron’s native menus look like the rest of the system and need less code. They would need a call
to the main process and a second menu for browser development.

An icon on every row gives the eye something to look for, but several actions would share a vague
one, and the command menu shows that similar rows still have to be read.

Submenus make the menu shorter, but hide actions behind a word that the reader has to guess.

Pierre Trees can open menus for its rows. File headers, the selection and the branch would still
need another way.
