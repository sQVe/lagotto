# ADR 0019: Show every tooltip through one shared tooltip

**Date**: 2026-12-22\
**Status**: Accepted

## Context

The browser’s own `title` tooltips are slow, cannot be styled and cannot hold more than plain text.
Buttons come from Effect UI, file headers are plain DOM and tree rows sit in Pierre’s shadow DOM, so
no component can wrap them all.

## Decision

Keep one tooltip for the window. An element says what its tooltip holds through data attributes, and
the tooltip finds them from the pointer or the keyboard focus, also inside the shadow DOM.

Wait until the pointer has been still for 700 ms, or for as long after the last key that moved the
focus. Counting from when the pointer enters an element shows tooltips while it is still moving,
because rows are wide. Showing the next at once after another feels random, because file headers and
tree rows all have tooltips and the pointer rarely leaves them for long.

Show nothing when the element already shows all that its tooltip says. Text that is cut off still
gets one.

Effect UI’s tooltip places the popup. It goes below an element, but beside a row of the tree, where
it would otherwise cover the rows that the reader goes to next.

## Consequences

Every tooltip looks and behaves the same, and adding one takes no new component. The tooltip is
hidden from screen readers, so each control still needs its own accessible name and description.

The tooltip closes when the pointer leaves the element, also when it moves onto the tooltip.
Otherwise it would get in the way of what is below it. A long one is therefore hard to read at high
zoom, and WCAG 1.4.13 is not met.

## Alternatives considered

Wrapping each control in Effect UI’s tooltip is simplest for buttons, but file headers and tree rows
would need a second implementation.

Keeping `title` needs no code, but gives no control over speed, looks or content.
