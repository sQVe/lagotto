# ADR 0029: Show changes at once and fade only dialogs and other reviews

**Date**: 2026-12-24\
**Status**: Accepted

## Context

Reviewers go through a diff with many quick key presses. Motion that they have to wait for slows
every one of them down, and is easy to add one effect at a time.

## Decision

Show every change at once. Dialogs and the blur behind them fade, in 100 ms both ways, because they
cover the whole page. So does another review, for the same reason. Never delay input, and never
animate navigation, scrolling or layout.

Going on from a file that Space finished waits a moment, so that the reader sees the mark. The mark
is on screen and saved at once, and every key works meanwhile, so no input waits. This also holds
with reduced motion, because nothing moves.

While the reader drags files, the rows make room in 150 ms. The hand is slower than that and the gap
shows where the file lands, so nobody waits. The same moves by key or button happen at once. With
reduced motion the rows jump.

When another branch opens or another base loads, a veil over the review fades in, and fades out once
the other review is there. The code of another branch then fades in when its first screen is drawn.
Each takes 100 ms, as for dialogs. Without this, the window goes from gray to white to empty to code
within a second, and that flashes. Code that takes more than a second shows piece by piece, so that
a slow review says that it loads. Where the reader left the review, it waits up to two seconds for
that place.

Keys and clicks work meanwhile, so the browser must never fade the page itself, which would take the
clicks. With another base, and when newer changes load, the code on screen stays until the new code
is drawn, for at most two seconds, and is then replaced at once. Only a review that had no files
fades its first ones in.

Keep these fades with reduced motion, except that the veil then goes away at once, because nothing
changes size, shape or place. Motion that is only for fun, such as the logo's, stays off then.

The dog of the logo sniffs while another branch opens or another base loads, until the review is
there. A slow load then does not look stuck. The dog starts after 300 ms, so that a short wait stays
calm, and nobody waits for it. With reduced motion it stays still, and the words are enough.

## Consequences

The window keeps up with the keyboard. A jump gives no hint of the direction it went in, so the
current file and change must be marked clearly. No check looks for motion, so review must.

## Alternatives considered

Animating scrolling and layout would show where things went, but the reader would wait for the code
at every jump.

No motion at all would be simpler still, but the blur behind a dialog would flash over the page.
