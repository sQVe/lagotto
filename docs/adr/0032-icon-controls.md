# ADR 0032: Show controls as icons without their names

**Date**: 2026-12-24\
**Status**: Accepted

## Context

The controls share the window with the code and the file names, which are what the reviewer came to
read. A name beside each control takes room and draws the eye.

## Decision

Show a control as an icon alone when an icon says enough. When it is unclear, look for a clearer
icon before adding a word. Put the name in [the tooltip](./0019-shared-tooltip.md) and in the
accessible name. Menus and dialogs keep their words.

Not every action gets an icon. The header of a file says things about the file, but has no icons for
what can be done with it. Those actions are in its right-click menu and in the command menu, and the
common ones have a hotkey. When the header says that something is hidden, a click there shows it,
and another can hide it again.

## Consequences

The sidebar and the file headers stay calm. A new reader has to rest the pointer on an icon to learn
its name, and every such control needs a tooltip. Nothing on a file header shows that it has a menu,
so a new reader has to find it, or the command menu.

## Alternatives considered

A name beside each icon needs no learning, but costs room in every header and in a narrow sidebar.

Icons for the actions of a file are easier to find. They repeat in every header, though, and the
reader who uses them most already knows the hotkeys.
