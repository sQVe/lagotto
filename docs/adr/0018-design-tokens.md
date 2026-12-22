# ADR 0018: Style Lagotto with checked design tokens in plain CSS

**Date**: 2026-12-22\
**Status**: Accepted

## Context

Colors and sizes written into each style drift as people and coding agents add features. The diff
draws in a shadow DOM with its own theme. The current look is temporary, so replacing it should not
mean editing every view.

## Decision

Name every color, font, text size, space and corner radius as a CSS custom property. Name colors by
purpose. Keep all colors in one theme file, which holds nothing else. Pierre reads its colors from
the same properties, because custom properties reach into a shadow DOM.

Row heights stay in TypeScript, because scrolling depends on them. The code passes them to the
styles.

Wrap each control once and draw every instance through the wrapper. Do not use Tailwind or another
styling library.

The full check parses the styles and code and rejects anything that goes around these rules. It also
checks that each theme is complete and its text is readable. Written guidance alone is easy to miss.

## Consequences

Replacing the theme file changes the window and the diff. Each failure says what to use instead, so
an agent can correct itself. We maintain the check and its list of text and background pairs. It
cannot tell when a valid token is used for the wrong purpose, and it knows only common styling
libraries, so review still covers both.

Theme colors must be plain hex values, because the contrast check cannot resolve other forms.

## Alternatives considered

Tokens defined in TypeScript would catch a misspelled name while typing. They need a step that
generates CSS, and the check catches the same mistake without one.

The Design Tokens Community Group format would let design tools share the values. No other tool
reads them today.

Tailwind puts styling choices in each view, which works against one shared control, and its classes
do not reach the diff’s shadow DOM.

The component systems built on Effect UI are young and would add their own changes to an API that is
already unstable.
