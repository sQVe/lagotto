# ADR 0014: Serve a review from a temporary patch snapshot

**Date**: 2026-12-21\
**Status**: Accepted

## Context

A reviewer can jump directly to the end of a branch or copy text that has left the viewport. Working
files can change between those actions.

## Decision

Stream Git output into a temporary file per connected client. Index byte ranges and split-row counts
while writing. Send the ordered file list and page heights first. Serve patch text by page number
from the snapshot for both rendering and copying. Release it when the client disconnects or replaces
the review.

When rendering Markdown or an SVG image, address the base blob by merge-base commit and original
path from the review manifest. Reconstruct the other revision from captured pages. Bound the base
and patch sizes before transferring them. This preserves reference definitions and surrounding
context without reading the working file again or copying every unchanged line at startup. Draw an
SVG only through an image element, where a browser runs no scripts and loads nothing from the
network.

Copy changed raster images into the same temporary folder while opening the review, with a limit for
each file and for all of them together. Read the old version from the base commit. Decide the image
type from the bytes, because a file name can be wrong.

## Consequences

Jumps have stable positions and page requests cannot mix later edits into a loaded review. Opening a
review still scans the diff once and needs temporary disk space proportional to it. Reloading picks
up edits. Rows bound the work per page, but a very long line can still be costly.

## Alternatives considered

Running Git again for every range could change the text under a selection. Sending every patch in
one response would require the renderer to hold the full review before displaying a single line.
