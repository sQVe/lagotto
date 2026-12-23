# ADR 0024: Hide whitespace changes where a language ignores them

**Date**: 2026-12-23\
**Status**: Accepted

## Context

Putting code inside an `if` moves every line in it. The diff then shows the whole block as removed
and added, and the line that really changed is hard to find. In some languages the same indentation
is the change.

## Decision

Hide whitespace changes by default, but only in files whose type is on a list of languages that
ignore them. Keep them in every other file, also when the type is unknown. Shell scripts and style
sheets are not on the list, because there a space separates two words or two selectors. A renamed
file needs both of its names on the list. Keep them in documents that Lagotto can draw, because the
drawn view shows the whole diff.

Never hide in silence. A file that hides whitespace changes says so in its header, and a click there
shows them. A file where only whitespace changed stays in the list and says that. The line counts
are those of the changes on screen.

## Consequences

A space inside a string is hidden too, because Git does not know the language. The header is the
only warning. A language that is not on the list shows more than it has to until somebody adds it.

## Alternatives considered

Showing whitespace changes by default, like Git and GitHub, never hides anything, but most readers
would not find the choice that makes such a diff readable.

A list of the languages where indentation counts would be shorter. A language missing from it would
then hide real changes.
