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

## Consequences

The sidebar and the file headers stay calm. A new reader has to rest the pointer on an icon to learn
its name, and every such control needs a tooltip.

## Alternatives considered

A name beside each icon needs no learning, but costs room in every header and in a narrow sidebar.
