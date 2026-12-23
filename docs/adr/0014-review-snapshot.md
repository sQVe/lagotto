# ADR 0014: Serve a review from a temporary patch snapshot

**Date**: 2026-12-21\
**Status**: Accepted

## Context

A reviewer can jump directly to the end of a branch or copy text that has left the viewport. Working
files can change between those actions.

## Decision

Stream Git output into a temporary file per connected client. Index byte ranges and row counts while
writing. Send the ordered file list and page heights first. Serve patch text by page number from the
snapshot for both rendering and copying. Release it when the client disconnects or replaces the
review.

List the pages for two columns and for one in the same pass. A long rewrite in one column shows all
removed lines before the added ones, so it needs other pages than two columns do. Number both in one
series, so a page number says all there is to know about a page. Leave out the second list for a
file that replaces no lines, because its pages are the same.

Note in the same pass where the changes start in each list, and send that with the file list. The
hotkeys for the next and previous change can then go straight to a page that is not loaded.

Note the hidden lines before each hunk there too, and the function names that Git writes beside
them. The patch does not say how long the old file is, so the lines after the last hunk stay unknown
until someone reads that file.

Copy the old version of a file into the temporary folder the first time its hidden lines are wanted.
Find it by the id that Git lists for it, because two odd file names can decode to the same text.
Note where each line starts. Serve the hidden lines as patch text, so they are drawn, selected and
copied like any other page. Hidden lines are the same in both versions, so the old one is enough.
Only the host relies on that.

When rendering Markdown or an SVG image, address the base blob by merge-base commit and original
path from the review manifest. Reconstruct the other revision from captured pages. Bound the base
and patch sizes before transferring them. This preserves reference definitions and surrounding
context without reading the working file again or copying every unchanged line at startup. Draw an
SVG only through an image element, where a browser runs no scripts and loads nothing from the
network.

Search text in the host, because the window only has the pages near the screen. Read the snapshot
again for each search, one file at a time in the order of the tree, and stop at 1,000 matches. A
newer search stops an older one. An index would make every review slower to open, and reading a
million changed lines takes less than half a second. The window tells which hidden lines are open,
and the host searches those too, in the old version it copied. So one answer has every match in
order. Opening or closing lines searches again.

Copy changed raster images into the same temporary folder while opening the review, with a limit for
each file and for all of them together. Read the old version from the base commit. Decide the image
type from the bytes, because a file name can be wrong.

## Consequences

Jumps have stable positions and page requests cannot mix later edits into a loaded review. Opening a
review still scans the diff once and needs temporary disk space proportional to it. Reloading picks
up edits. Rows bound the work per page, but a very long line can still be costly.

## Alternatives considered

Asking Git for more context would need no copy of the old file, but it diffs the working file again
and could show newer edits.

Asking the host for a new review at each change of layout would keep one list, but takes seconds on
a large review and could show newer edits.

Running Git again for every range could change the text under a selection. Sending every patch in
one response would require the renderer to hold the full review before displaying a single line.
