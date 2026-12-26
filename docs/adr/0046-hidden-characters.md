# ADR 0046: Say in the header of a file that its code has hidden characters

**Date**: 2026-12-26\
**Status**: Accepted

## Context

Some characters show nothing, and others turn the direction of a line. With them, code can read as
something else than it does, and a file can seem to have another name.

## Decision

Say in the header of a file that an added line has such a character, because the reader sees the
header before the code. Say nothing about removed and unchanged lines, because the change did not
bring those in.

Look only for characters that rarely have a good use. Emoji, Persian and Hindi need some that show
nothing, and a warning that is often wrong is soon ignored.

In the name of a file, show a sign in place of each. A name has no line to go to, and it must not
read as another one. Copy names and code exactly, because a changed copy would no longer match the
file.

## Consequences

The reader learns which file to look at closely, but not which line. Text can still hide in the
characters that languages need. Each view that draws the name of a file must put in the signs
itself.

## Alternatives considered

A mark at the place itself would show the line too. It would have to go into code that the reader
can select and copy, and a reader could still scroll past it.
