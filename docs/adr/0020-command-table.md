# ADR 0020: Keep commands and hotkeys in one table

**Date**: 2026-12-22\
**Status**: Accepted

## Context

A hotkey is shown in tooltips, in the command menu and beside menu actions, and is handled somewhere
else. Written separately, those places drift apart, and Linux and macOS use different keys.

## Decision

Name each command and its keys once, in one table. Everything that shows or handles a hotkey reads
it. The component that carries out a command listens for its hotkey, so the table holds no behavior.

The command menu lists the whole table, because some commands have no button whose tooltip could
show their hotkey.

Use Ctrl+P to go to one file and Ctrl+F for the search field, as in editors and browsers. Ctrl+F in
the field switches between text and file names. Tab would be shorter, but people expect it to move
on, above all with a screen reader.

## Consequences

A new command shows up in the list by itself. Three hotkeys are also written outside the table, so a
change there has to be made in both places. The diff handles the keys that copy, because only it
knows the selection. It handles Space too, which a focused control or text field can need for
itself. The Markdown button names the keys of the command menu, because `src/kit` cannot import from
`src/ui`.

## Alternatives considered

Writing the keys at each control needs no table, but nothing would catch a tooltip that shows the
wrong keys.

Letting people change the hotkeys would need storage and conflict handling that nobody has asked
for.
