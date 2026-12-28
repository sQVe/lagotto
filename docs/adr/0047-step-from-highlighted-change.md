# ADR 0047: Go from change to change from the highlighted one

**Date**: 2026-12-26\
**Status**: Accepted

## Context

One change is always highlighted, and Space marks it as viewed. After a scroll, it has to be one
that the reader can see, and it should not move while they still read it. J and K can go on from
there, or from the top of the screen. The two differ when a viewed change is on the screen above the
highlighted one, and then J would go back to it.

## Decision

After a scroll, the highlighted change stays the same while half of it is on screen, or as much of
it as fills half of the screen. Then the highlight goes to the first change that shows as much and
is not viewed yet, also in the next file. A viewed one is highlighted only when no other shows as
much. The highlight goes above the screen only when no change is on it. A file without changes, at
the top of the screen, has no highlight until the reader scrolls into it.

J goes to the change after the highlighted one, and K to the one before it, also after a scroll or
right after a file opens. What is highlighted is what the reader takes as the current change, so J,
K and Space all act on it.

J and K stop at viewed changes too, also at the viewed part of a change, so that the reader can go
back to one and take its mark away. Only Space passes by them, to what is left.

J goes to the highlighted change itself when it starts below the screen, where nobody sees it, or is
in a preview that still loads. When it starts above the screen, J goes to the first change below the
top of the screen, and K to the start of the last one above it.

## Consequences

The first J after a scroll, or in a file that just opened, passes the highlighted change instead of
bringing it to the top of the screen.

When only the end of a file is at the top of the screen, the highlight can be in the next file. The
list then marks that file, and V acts on it too, although the header at the top names the one
before.

A viewed change that stays highlighted after a scroll keeps its mark. Space goes from it to a change
that is left.

The highlighted change is in the file that is marked in the list. The list follows the highlight, or
marks the file at the top when nothing is highlighted, except in the last screen of the review,
where files cannot reach the top. There the place that decides moves down from the top of the screen
to the bottom, so that each file gets its turn and the last one is marked at the end. Lines that
open or close there move the end of the review, but the file stays marked while its header stays at
its place on the screen. There too, the highlight stays on a change that shows as much, until the
scroll gets to the turn of another file. At the very end, the last file is marked.

## Alternatives considered

Highlighting the first change that starts on the screen is simpler, but a scroll of a few pixels
then moves it off a change that is still in full view. At the end of a file, nothing on screen is
highlighted.

Counting from the top of the screen brings the first change there to the top, but ignores the
highlight. J can then land on a viewed change, where the next Space takes its mark away.
