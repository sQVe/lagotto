# ADR 0004: Render diffs with Pierre Diffs

**Date**: 2026-12-21\
**Status**: Accepted

## Context

A reviewer needs to select text on one side of a diff while scrolling through more lines than fit on
screen.

## Decision

Render diffs with Pierre Diffs. Its JavaScript API lets us use a virtualized diff viewer from Effect
UI without adding React.

## Consequences

We can build review interactions on an existing renderer. Its handling of selection and offscreen
rows limits what we can change without patching it.

## Alternatives considered

A custom renderer would give us control over every interaction but leave us responsible for keeping
selections intact as rows enter and leave the viewport.
