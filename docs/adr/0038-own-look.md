# ADR 0038: Take the look of the window from the logo

**Date**: 2026-12-25\
**Status**: Accepted

## Context

Lagotto first used neutral greys with a blue highlight. That is easy to read, but many developer
tools look the same, and this one was easy to mistake for T3 Code. Reviewers read code here for
hours, so the look must be its own without pulling the eye away from the code.

## Decision

Take the colors from the dog in the logo. Light has cream margins, warm white pages and navy text.
Dark turns this around, with navy margins and pages and cream text. Color the edge around the code,
and keep the page behind the code nearly neutral, so that green and red stay easy to tell apart.

Give each accent one meaning:

- **Navy in light and cream in dark** marks where the reader is and what is on.
- **Russet** marks what needs attention, most of all what the reader wrote.
- **Ochre** marks an edited paragraph.
- **Green and red** only say added and removed.

Draw what is skipped as a dotted trail, such as hidden lines and the lines between two parts of a
comment. A solid line joins what belongs together.

## Consequences

Lagotto can be recognized without its logo, and its light and dark versions look like one product. A
new feature that needs an accent must fit one of these meanings. Warm margins shift how other colors
look beside them, so a new color has to be judged in the window and not on its own.

## Alternatives considered

Navy margins in light too would be the most striking, but look like other tools with a dark sidebar.
The eye would also move between a dark and a bright area all day.

Warm paper with a brown highlight is calm, but looks like Claude. Its highlight is also too close to
the red of removed lines.

A row filled with solid navy for the current file is easy to recognize. It draws more attention than
the code, and hides the green and red letters in that row.
