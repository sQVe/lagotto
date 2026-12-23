# ADR 0018: Style Lagotto with design tokens in plain CSS

**Date**: 2026-12-22\
**Status**: Accepted

## Context

Colors and sizes written into each style drift as people and coding agents add features. The diff
draws in a shadow DOM with its own theme. The current look is temporary, so replacing it should not
mean editing every view.

## Decision

Name every color, font, text size, space and corner radius as a CSS custom property. Name colors by
purpose. Keep all colors in one theme file, which holds nothing else. Pierre reads its colors from
the same properties, because custom properties reach into a shadow DOM. A theme sets a light and a
dark value for each color, and the window follows the system.

The reader picks one of five syntax themes for code. Each has a light and a dark version, so it
follows the system too and needs one choice instead of two. A syntax theme sets only the text of
code. The window and the green and red of changes stay, because they carry meaning. Most themes made
for an editor are too faint on a changed line, so each color moves toward black or white until its
contrast is 4.5 to 1 there.

Ship IBM Plex Sans and Mono with the app, so the text looks the same on every machine and needs no
network.

Row heights stay in TypeScript, because scrolling depends on them. The code passes them to the
styles. The height of a line follows from the text size that the reader picks, in whole pixels.

The reader can name any font on the computer for code. The font that Lagotto ships comes after it in
the list, so a missing one never breaks a review.

Wrap each control once and draw every instance through the wrapper. Do not use Tailwind or another
styling library.

Check the styles with Stylelint, its standard rules and our token rules, as part of the full check.
A small check of our own confirms that each theme is complete and its text is readable. Both exist
to catch honest mistakes, not every way around the rules. Written guidance alone is easy to miss.

Leave the code to the [design system guide](../design-system.md) and review. That covers inline
styles, unwrapped controls and styling libraries.

## Consequences

Replacing the theme file changes the window and the diff. A failure for a raw color or size points
to the tokens, so an agent can correct itself. We maintain the list of text and background pairs. An
inline style, an unwrapped button or a styling library passes the full check, so review must catch
it. So must a valid token used for the wrong purpose.

Theme colors must be plain hex values, because the contrast check cannot resolve other forms.

## Alternatives considered

All 65 themes that come with Pierre would let everyone find theirs. Measured on Lagotto's rows, only
6 are readable everywhere, and all 6 are dark.

A checker of our own that also parses the TypeScript would catch inline styles and unwrapped
controls. It grew larger than the styles it checked, and each review found new ways around it.

Stomme could hold the shared parts, but Lagotto is the only project that would use them. A lint rule
in its Effect UI preset would fit once a second project needs one.

Tokens defined in TypeScript would catch a misspelled name while typing. They need a step that
generates CSS, and the check catches the same mistake without one.

The Design Tokens Community Group format would let design tools share the values. No other tool
reads them today.

Tailwind puts styling choices in each view, which works against one shared control, and its classes
do not reach the diff’s shadow DOM.

The component systems built on Effect UI are young and would add their own changes to an API that is
already unstable.
