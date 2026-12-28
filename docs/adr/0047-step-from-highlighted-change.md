# ADR 0047: Go from change to change from the highlighted one

**Date**: 2026-12-26\
**Status**: Accepted

## Context

One change is always highlighted, and Space marks it as viewed. After a scroll, that is the first
change on the screen that is not viewed yet. J and K can go on from there, or from the top of the
screen. The two differ when a viewed change is on the screen above the highlighted one, and then J
would go back to it.

## Decision

J goes to the change after the highlighted one, and K to the one before it, also after a scroll or
right after a file opens. What is highlighted is what the reader takes as the current change, so J,
K and Space all act on it.

J goes to the highlighted change itself when it starts below the screen, where nobody sees it, or is
in a preview that still loads. When it starts above the screen, J goes to the first change below the
top of the screen, and K to the start of the last one above it.

## Consequences

The first J after a scroll, or in a file that just opened, passes the highlighted change instead of
bringing it to the top of the screen.

When the end of a file is at the top of the screen, its last change is highlighted above the screen.
J then goes to the first change of the next file, also when that one is viewed.

The highlighted change is in the file that is marked in the list. That is the file at the top of the
screen, except in the last screen of the review, where files cannot reach the top. There the place
that decides moves down from the top of the screen to the bottom, so that each file gets its turn
and the last one is marked at the end. Lines that open or close there move the end of the review,
but the file stays marked while its header stays at its place on the screen. At the very end, the
last file is marked.

## Alternatives considered

Counting from the top of the screen brings the first change there to the top, but ignores the
highlight. J can then land on a viewed change, where the next Space takes its mark away.
