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
selected text from the same snapshot when copying. In one column, selected characters belong to one
version, so they skip the lines of the other. Whole lines there have a range in each version, as a
change added by its colored edge does. The reader then goes straight down the screen, and leaves
nothing behind between two selected lines. Side by side, whole lines have the version that the
reader is in, because the other one has a column of its own. A range needs only its first and last
pages, however long it is.

Make a change the current one with a click on its colored edge, and select nothing. A whole change
that is selected and one that is current mean the same for Space, and the fill of a selection hides
which lines are new. Show the buttons to mark it and comment on it after that click, so that the
mouse can do both. Take them away when the reader goes elsewhere, because they cover code.
Ctrl+click on the edge does select the change, because only a selection can hold several. Ctrl+C
copies only a selection, so that it never copies what does not look selected. Y copies the current
change.

Keep whole lines as a list of picks, because Ctrl+click adds and removes them one by one. Mark only
the selected versions of a line as viewed, so that Space does what the highlight shows. An unchanged
line is one line in two places, so it leaves a change in both. After marking a selection, select
only the next line of the change that is not viewed, also when marks part that change, because one
more press on a whole change could mark code that nobody read. Side by side, after the last lines of
one version go to the other version, when nothing in that is viewed yet, because it is easy to leave
behind. A line above the selection was skipped on purpose, so go on to the next change instead of
back to it, and select nothing there, as after marking the current change.

Space marks what the reader sees marked: the selection, or else the current change. It marks a whole
file only when that shows no changes, and M marks any file. Space never takes back the mark of a
whole file, because one press too many would undo work that is off screen. Going elsewhere with a
key clears the selection, so there is only one target. Ctrl+Space would clash with switching the
keyboard language on macOS and with selecting in the file tree.

After Space marks a change, keep it on screen when the next one fits below it, so that the reader
sees what the key did. Leave room for some lines after the next one, because a change at the edge of
the screen is hard to read without them. When both do not fit, scroll only until the next one does,
so that the end of the marked part stays. Go to the next one instead when too little of that part
would be left to notice the mark. Pages that load later may scroll on, but never back up. After the
last change of a file there is no next one to fit below it, and closing the file at once would hide
what the key did. So keep the file open and in its place for a quarter of a second, with its mark
already saved. Any other key, a click or a scroll means that the reader is not done there, so the
review then stays until they go on. The file stays in its place until then, also after a click in
another file, because the page would otherwise move under the pointer. Space during the pause goes
on at once and marks nothing. It marks nothing just after the pause either, because nobody has had
time to see the next change yet.

J and K leave the diff still when the next change fits on screen with eight lines above and below
it, and only the frame moves. Otherwise they scroll just as far as that takes. The reader then keeps
their place, which a jump for every change would lose. With less room, what is left is shared above
and below. A change longer than the screen goes near the top. Always putting the change near the top
would give the eyes one place to look at, but it moves code that the reader can already see. Space
keeps three lines instead, because with eight it would more often push what it just marked off the
screen.

Copy the picks in the order they have on screen, each line once. Copy only the new lines of a pick
that also has removed ones, because code with both versions in it does not run.

Draw two columns when each fits 80 characters at the current text size, and one column otherwise,
unless the reader picks one. Let the browser measure that width, because a number of pixels would be
wrong for another text size. It allows for line numbers of four digits, so one very long file does
not decide the layout of the whole review. Change the layout only once a resize has stopped and the
pointer is let go, so it never flickers.

Offer a third layout in which each column has only its own lines, because empty rows and lines
pulled apart make the code harder to read as it is written. Join the old and the new lines of each
change with a band between the columns. In a column that has none of its lines, end the band at the
edge, because a line across the code looks like a change of its own. Start both columns level at
each page, and leave what is empty at its end. A review of only changed code has many short pages,
so lines that belong together stay close without scrolling the columns apart. Keep the rows of two
columns for everything that counts rows, and measure where their lines are. Outline the current
change along its band, because a rectangle around both sides would hold lines that are not in it.
Pierre has no such layout, so hide its empty rows in CSS and draw the bands ourselves. Automatic
never picks it.

In that layout, join a block of lines that only moved within its file with the place where it was,
because nobody has to read it again. Find such blocks where we read Git's patch: Git can color moved
lines, but does not say which old block belongs to which new one. Take only lines that are exactly
the same, at least three with words and 40 letters or digits together, because shorter blocks in our
own history often were the same by chance. Start from a line that is there once on each side. A
wrong pair would tell the reader to skip code that is new. Draw the bands over all pages of the
file, because a block mostly moves to another hunk, and leave more room between the columns of such
a file, so that bands that cross can be followed. When both places do not fit on the screen
together, show a label that goes to the other one instead of a band that runs out of view. Count,
view and comment on moved lines as on any other removed and added lines.

Wrap long lines unless the reader turns it off. Pierre wraps and keeps both versions of a line
level. We add how far continued rows start in, in CSS, so selection still works on real text.
Splitting lines into rows ourselves would give exact heights early, but copying would have to undo
it.

When the layout, the wrapping or the width changes, keep the row at the top in place. Remember its
line and first character at every scroll, because a new width has already moved the text by the time
we hear of it. For a new layout or wrapping, wait until the page at the top is drawn. Find the line
in the new pages by line number, and move it back once it is drawn. Row counts alone cannot place
it, because wrapping makes pages taller than expected. A new width also drops the heights of pages
off screen. Until they are drawn again their height is a guess, so the scrollbar can move a little.

After End, keep the end of the review in place instead, until the reader does something else. The
height of the last pages is a guess too, so the end moves away when the reader gets there.

Leave out the scrollbar for long lines that do not wrap, because it would take an empty strip below
every file. They still move sideways with a trackpad or Shift and the wheel. In rendered Markdown,
each line of code and each row of a table is an element of its own. Move all of a block sideways
together, so that nothing in it looks cut off on its own.

Draw hidden lines that the reader opens as extra pages. Give them page numbers after those of the
review, so everything that works with pages needs to know little about them. They are no change, so
the hotkeys, the counts and the marks skip them. Keep what is open in the diff view and forget it on
reload.

Opening lines keeps the row beside the click in place until the reader scrolls. Long lines can wrap,
so the height of a new page above that row is a guess until it is drawn.

Chromium scrolls ahead of the code that draws pages. Keep the drawn pages in a sticky layer that
stops at their ends, so a fast scroll never shows an empty pane. When a scroll reaches pages that
are not read yet, or hidden lines that are not known yet, keep the last code in view for a short
while and swap once they are. A slower read shows that it loads.

Read pages ahead of the scroll and keep the last ones that were drawn, within limits, so going back
does not wait.

Chromium limits how tall an element can be, and zoom changes that limit. When a review is taller,
scale the scroll position to the range that Chromium allows, and remember the exact place of a jump.
Splitting such a review would break scrolling and selecting across it.

Reserve a fixed row outside the scroll container for the active file. Move its actual header into
that row when the inline header has scrolled past the top. This keeps the visible controls and their
click targets together without switching positioning rules based on scroll speed.

In two columns Lagotto chooses which lines Pierre draws beside each other. An insertion can put the
rest of a change beside unrelated lines. Within each page, pair lines that share at least six in ten
words and are each other's single best match. Keep Pierre's placement when the match is unclear or
would change the order or add rows, so the reader keeps their place.

Let Pierre draw the lines, but find the changed words with the comparison from VS Code, from the
vscode-diff package. Pierre compares a removed line with the added line in the same place, so it
marks the wrong words when lines were added or moved. VS Code compares all lines of a change as one
text and joins marks with almost no text between them. We patch one number in the package, so the
marks are the same as in codediff.nvim, which the owner finds easiest to read. Git still decides
which lines changed, so draw marks only on those. A large change takes longer to compare than one
frame, so do it in a worker, ahead of the scroll. The lines show at once and the marks follow. Leave
a line without marks when none of its words stayed the same, because its color already says that it
is new or gone, and marks of uneven width in every line draw the eye from the edited words. In a
line without words, its signs count instead, and in a blank line its spaces, so small edits keep
their mark.

For Markdown, compare parsed blocks from both revisions with markdown-it and use diff for inline
word changes. Build DOM nodes from a small set of formatting tokens. Keep HTML inert, represent
images by text and expose link destinations without navigation. Retain the source renderer for
hidden changes and when document comparison exceeds its budget.

## Consequences

The number of mounted rows is independent of the total patch size. We depend on Pierre’s shadow DOM
for hit testing. The browser cannot select a word or a line in a selection that we draw, so we find
the word under a double-click and the line or paragraph under a triple-click ourselves. Highlighting
starts afresh at page boundaries, so a multiline token can lose its syntax color. A change that
crosses a page boundary in one column can have marks on more words than changed, because each page
is compared alone. One person maintains vscode-diff. If that ends, copy the few files that we use.
Copying a large selection can require reading many pages.

Connected columns rely on the attributes that Pierre gives its empty rows, so check them with each
new version. A change that crosses a page boundary has a band on each page.

## Alternatives considered

Scrolling connected columns at different speeds keeps them level through a whole file, but every
part that places, measures or scrolls pages assumes one position for both.

Pierre’s CodeView recycles rows, but native text selection lost its starting point when the anchor
row left the viewport. Its line selection cannot represent two partial lines.

Keeping a whole FileDiff mounted preserves native selection but puts every line of a large file in
the DOM. A custom diff renderer would duplicate Pierre’s layout and highlighting, and so would a
comparison of our own duplicate years of work on which marks are easy to read.
