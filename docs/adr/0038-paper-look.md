# ADR 0038: Separate parts of the window by tone and space

**Date**: 2026-12-25\
**Status**: Accepted

## Context

Lagotto used neutral grays, a blue highlight and a bordered card for each file. It was hard to tell
from other developer tools, and the borders and strong fills took attention from the code. New
colors alone did not help, because the window kept the same shape.

## Decision

Make the window look like paper. The file list, file headers and code share one warm, off-white
page, or a warm, dark one. Space sets files apart, not borders. Only what lies on top of the page,
such as a menu, dialog or comment, has a surface of its own with an edge and a shadow.

Mark changed lines with a green or red line number, and a bar between the number and the code, close
to the text that it is about. Give the code of a changed line a faint fill, so the reader sees at
once which lines belong to the change, and the words that changed a slightly stronger one, unless
the whole line is new or gone. The number stays on the page. Do this in one column and in two. In
connected columns the fill also runs behind the number, out to the band, so show the bar there only
on a viewed change, on selected lines and while the whole change is pointed at. A new or removed
file has no fill, because all of it changed and a fill would say nothing. In a rendered document,
give new and removed blocks a faint fill too. Orange marks where the reader is and what needs
attention.

In connected columns, give lines that only moved blue or violet instead of green and red, because
they are neither new nor removed. Let each next move of a file take the other color, so that bands
that cross can be told apart. Say what the color means in a tooltip on those lines and their bands.
A word in each band was hard to read across its edge, and made the gap busy.

Let color say that a change is not viewed yet. A viewed change turns gray, also when it is the
current one or pointed at. When the current one kept its red or green number, it was hard to see
that it was viewed.

Put a thin gray frame with a slight shadow around the current change, and make its numbers bold. The
frame goes around everything that Space marks, across both columns, with the comments and unchanged
lines in between. In a change that is viewed in part, that is only the part that the reader is at,
as [ADR 0023](./0023-viewed-files.md) says. It is the one place where a line sets code apart,
because the reader has to find the change at a glance, also a single added line in a wide window. It
adds no color to the code and stays the same on viewed and selected lines. Do the same in rendered
documents and at pictures.

## Consequences

More of the window belongs to the code, and a comment is easy to tell from it. The fills cover much
of the window in a large change, so they must stay faint. Marks for viewed, selected, found and
pointed-at code go on top of them and must stay easy to tell apart. New parts have to be set apart
by space or tone, which takes more care than drawing a border.

The frame has to be measured again when code wraps, loads or makes room for a comment. In the middle
of a change taller than the window, only its sides show.

## Alternatives considered

A darker file list beside a white page is what most tools do. It splits the window in two and makes
the list compete with the code.

A fill behind only the changed words is the calmest. But a reader then has to put the lines of a
change together from the bar and the numbers, which is hard in one column.

A deeper shade behind the numbers of the current change is calmer than a frame, but hard to find
beside larger changes. The same shade behind its code is what pointing at a change shows.

An orange bar at the left edge marks the current item in lists. In two columns it is far from an
added line on the right, and with one in each column there are two marks for one change.

Only the current change with a fill makes the others hard to tell from viewed ones.

Square, gray panels with thin lines between them save as much space, but every line is one more
thing to look past.
