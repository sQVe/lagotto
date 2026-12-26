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
to the text that it is about. Fill only the words that changed, so the eye goes to them first. In a
rendered document, give new and removed blocks a faint fill too, because there are no line numbers.
Orange marks where the reader is and what needs attention.

## Consequences

More of the window belongs to the code, and a comment is easy to tell from it. A line of code that
is new throughout has no fill, so only its bar and number tell it apart. Those two must stay easy to
see. New parts have to be set apart by space or tone, which takes more care than drawing a border.

## Alternatives considered

A darker file list beside a white page is what most tools do. It splits the window in two and makes
the list compete with the code.

Pale green and red behind whole lines are easier to see from far away. In a large change they cover
most of the window, and the changed words stand out less.

Square, gray panels with thin lines between them save as much space, but every line is one more
thing to look past.
