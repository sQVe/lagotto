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
anything in this menu alone. What it copies is also on screen, a file also collapses from its
header, and the command menu has what else can be done with a file.

Leave text fields and everything else without a menu of ours to the browser or Electron.

## Consequences

Menus match the theme and work the same in the browser and in Electron. We place the menu and return
the focus ourselves, because no single element is its trigger.

## Alternatives considered

Electron’s native menus look like the rest of the system and need less code. They would need a call
to the main process and a second menu for browser development.

Pierre Trees can open menus for its rows. File headers, the selection and the branch would still
need another way.
