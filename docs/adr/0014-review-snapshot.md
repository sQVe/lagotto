# ADR 0014: Serve a review from a temporary patch snapshot

**Date**: 2026-12-21\
**Status**: Accepted

## Context

A reviewer can jump directly to the end of a branch or copy text that has left the viewport. Working
files can change between those actions.

## Decision

Stream Git output into a temporary file each time a review is loaded. Index byte ranges and row
counts while writing. Send the ordered file list and page heights first. Serve patch text by page
number from the snapshot for both rendering and copying. Release it when no connection shows it any
more. A second connection can show a loaded review too, for [ADR 0045](./0045-changes-since.md).
Before the app quits, wait for running saves and for the snapshot to be deleted.

Load newer changes over a second connection, so a page number never needs to say which review it
belongs to. The older review stays on screen, and keeps its snapshot, until the newer one is drawn.
Then both change places at once, and the older connection closes when no request can still wait for
an answer. A load that fails therefore changes nothing. Wait for marks and comments to be saved
before reading, so that the newer review has them. Move the cursor of a comment that is being
written along. Wait until the review has the first letter of a new one, because the newer review
would not know that comment, and the next letter would run a hotkey.

Start the read over when the reader starts a comment during it. An answer that is already on its way
would take the new box away. Once the newer diff draws, the older one can take no comment. Start it
in the newer one, on the lines that the reader was at, and ignore what they type until the box is
there or they pause. Start none when they go elsewhere first, or when the diff of that file is
another one, because the same lines can then be other code.

After a load, keep the first line on screen that the newer diff still has in place. Find it by its
number in the old version while that version is the same, and otherwise by its text and the lines
around it. The change that the reader went to stays the current one while the diff of its file is
the same. In another diff its number can be another change, and the next jump would pass one by.

Git lists all files before it compares them, and a file can change in between. Find the file of each
patch by the names that Git wrote above it, byte by byte, and never by its place in the list. A file
that is back to the base by then has no patch, so leave it out.

List the pages for two columns and for one in the same pass. A long rewrite in one column shows all
removed lines before the added ones, so it needs other pages than two columns do. Number both in one
series, so a page number says all there is to know about a page. Leave out the second list for a
file that replaces no lines, because its pages are the same. Send the first old and new line of each
page when its rows do not tell, because going to a line has to find the page before it is loaded.

Note in the same pass where the changes start in each list, and send that with the file list. The
hotkeys for the next and previous change can then go straight to a page that is not loaded.

Note the hidden lines before each hunk there too, and the function names that Git writes beside
them. The patch does not say how long the old file is, so the lines after the last hunk stay unknown
until someone reads that file.

Copy the old version of a file into the temporary folder the first time its hidden lines are wanted.
The window asks for the files near the screen first, then for a limited number of those ahead. The
end of a file and the names beside its hidden lines are then known before they scroll into view, so
no row changes while someone reads it. Find it by the id that Git lists for it, because two odd file
names can decode to the same text. Note where each line starts. Serve the hidden lines as patch
text, so they are drawn, selected and copied like any other page. Hidden lines are the same in both
versions, so the old one is enough, unless whitespace changes are hidden too.

Run Git twice at once when the review opens, the second time ignoring whitespace, and keep both
patches. Then hiding or showing whitespace changes never waits, and never picks up later edits. The
pages of the second diff follow all others in the same series. Let the second run use the patience
algorithm. Git's default takes many seconds on a long file that was indented anew and edited all
over.

Copy the index first, and let these runs and the list of untracked files read that copy. A file that
an agent stages in the meantime is then in the review, and only once.

A file can change between the two runs. Use its second diff only when Git read the same content both
times. Git leaves out a file where only whitespace changed, so check that in the first patch.

When a branch hides code ([ADR 0015](./0015-checkout-trust.md)), run both once more for those files
alone, and show these diffs of them instead. The snapshot is the only patch there is, so search,
similar edits, marks and comments all see the same code.

Git stops when a file goes that it already listed. When a file or the branch changed since the load
began, read all of it again, at most twice, and keep nothing of the read that failed. A file that
went and is back as it was counts too, because its times on the disk differ. Git itself misses that
only within the second in which it wrote its index. When nothing changed, take it that the
repository itself cannot be read, and say so at once.

Lines that a diff without whitespace changes leaves out can differ in their whitespace. Show those
of the new version, like Git does for the lines around a change. Build that version from the copy of
the old file and the first patch, because the working file can be newer.

When rendering Markdown or an SVG image, address the base blob by the commit compared with and its
original path from the review manifest. Reconstruct the other revision from captured pages. Bound
the base and patch sizes before transferring them. This preserves reference definitions and
surrounding context without reading the working file again or copying every unchanged line at
startup. Draw an SVG only through an image element, where a browser runs no scripts and loads
nothing from the network.

Search text in the host, because the window only has the pages near the screen. Read the snapshot
again for each search, one file at a time in the order of the tree, and stop at 1,000 matches. A
newer search stops an older one. An index would make every review slower to open, and reading a
million changed lines takes less than half a second. The window tells which hidden lines are open,
and the host searches those too, in the version it copied. For rendered Markdown, the window tells
the lines of every block that it draws, because a block can start or end beyond the lines that Git
shows around a change. The host leaves out those that its diff has. The window also tells which
files hide whitespace changes, and the host searches the other diff of those. So one answer has
every match in order and only what is drawn. Opening or closing lines, drawing a document for the
first time, or hiding whitespace changes, searches again.

Copy changed raster images into the same temporary folder while opening the review, with a limit for
each file and for all of them together. Read the old version from the base commit. Decide the image
type from the bytes, because a file name can be wrong.

Limit what a picture takes to draw as well, because a file of a few kilobytes can freeze the window
and fill the memory. Leave out a raster image of more than 67,108,864 pixels, which is 8,192 by
8,192, so photos of 50 million pixels still show. Read the size from the start of the file, and draw
an image that does not say its size there. Leave out an SVG of more than 30,000 elements, and count
an element each time that `use` repeats it, because the browser copies it each time. Both limits are
numbers that we picked from measurements. Refuse such a version like one that takes too many bytes.

## Consequences

Jumps have stable positions and page requests cannot mix later edits into a loaded review. Opening a
review scans both diffs and needs temporary disk space proportional to them. Loading again picks up
edits, and needs space for two snapshots for about half a minute. A cleanup that never ends would
keep the app running without a window. Stopping its runner ends such an app after a few seconds.
Rows bound the work per page, but a very long line can still be costly.

## Alternatives considered

Reloading the whole page would need no second connection, but the reader would lose their place,
their search and the code they opened.

Asking Git for more context would need no copy of the old file, but it diffs the working file again
and could show newer edits.

Asking the host for a new review at each change of layout would keep one list, but takes seconds on
a large review and could show newer edits.

Running Git again when whitespace is hidden or shown would open a review with one run, but could
show newer edits. Working the second diff out from the first patch would mean a diff algorithm of
our own.

Running Git again for every range could change the text under a selection. Sending every patch in
one response would require the renderer to hold the full review before displaying a single line.
