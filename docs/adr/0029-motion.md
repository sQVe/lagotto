# ADR 0029: Show changes at once and fade only dialogs

**Date**: 2026-12-24\
**Status**: Accepted

## Context

Reviewers go through a diff with many quick key presses. Motion that they have to wait for slows
every one of them down, and is easy to add one effect at a time.

## Decision

Show every change at once. Only dialogs and the blur behind them fade, in 100 ms both ways, because
they cover the whole page. Never delay input, and never animate navigation, scrolling or layout.

Going on from a file that Space finished waits a moment, so that the reader sees the mark. The mark
is on screen and saved at once, and every key works meanwhile, so no input waits. This also holds
with reduced motion, because nothing moves.

While the reader drags files, the rows make room in 150 ms. The hand is slower than that and the gap
shows where the file lands, so nobody waits. The same moves by key or button happen at once. With
reduced motion the rows jump.

Keep that fade with reduced motion, because nothing changes size, shape or place. Motion that is
only for fun, such as the logo's, stays off then.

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
