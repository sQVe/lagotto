# ADR 0004: Render diffs with Pierre Diffs

**Date**: 2026-12-21\
**Status**: Accepted

## Context

A reviewer needs to select text on one side of a diff while scrolling through more lines than fit on
screen.

## Decision

Use Pierre Diffs’ JavaScript FileDiff renderer for the visible pages of a continuous review. The
Effect UI mount owns the scroll position and recycles pages. Keep the two endpoints of a selection
as page, side, line and character offsets. Rebuild highlights from those positions and read the
selected text from the same snapshot when copying.

Reserve a fixed row outside the scroll container for the active file. Move its actual header into
that row when the inline header has scrolled past the top. This keeps the visible controls and their
click targets together without switching positioning rules based on scroll speed.

For Markdown, compare parsed blocks from both revisions with markdown-it and use diff for inline
word changes. Build DOM nodes from a small set of formatting tokens. Keep HTML inert, represent
images by text and expose link destinations without navigation. Retain the source renderer for
hidden changes and when document comparison exceeds its budget.

## Consequences

The number of mounted rows is independent of the total patch size. We depend on Pierre’s shadow DOM
for hit testing. Highlighting starts afresh at page boundaries, so a multiline token can lose its
syntax color. Copying a large selection can require reading many pages.

## Alternatives considered

Pierre’s CodeView recycles rows, but native text selection lost its starting point when the anchor
row left the viewport. Its line selection cannot represent two partial lines.

Keeping a whole FileDiff mounted preserves native selection but puts every line of a large file in
the DOM. A custom diff renderer would duplicate Pierre’s layout and highlighting.
