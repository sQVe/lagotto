# ADR 0004: Render diffs with Pierre Diffs

**Date**: 2026-12-21\
**Status**: Accepted

## Context

A reviewer needs to select text on one side of a diff while scrolling through more lines than fit on
screen.

## Decision

Render the selected file with Pierre Diffs’ JavaScript FileDiff API in an Effect UI mount. Keep its
rows mounted so a native text selection keeps its starting point as the reviewer scrolls.

## Consequences

Only the selected patch needs DOM nodes. Very large single files can take longer to render.

## Alternatives considered

Pierre’s virtualized CodeView can discard the row where a selection started as it scrolls out of
view.

A custom renderer would give us control over every interaction but leave us responsible for keeping
selections intact as rows enter and leave the viewport.
