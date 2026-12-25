# ADR 0039: Draw Markdown in the field where it is written

**Date**: 2026-12-25\
**Status**: Accepted

## Context

Comments go to coding agents, which read Markdown, so reviewers write it already. A separate field
and preview would have to switch at each edit, and a comment is always one click away from an edit.

## Decision

Draw the Markdown in the field itself, with CodeMirror. Show the markers of a part only while the
cursor is in it or right beside it, and none while the reader is somewhere else. The text stays
exactly what the reader typed, so what is saved and copied never goes through a conversion.

Keep a line as high with its markers as without them, also the fences around code, so that the code
under review stays in place.

Draw only what is certain. Brackets without an address stay, because `rows[0]` is more often code
than a link. A line of dashes under a paragraph makes no heading, because it is there for a moment
whenever a list starts under one.

CodeMirror adds its styles outside every layer of [ADR 0018](./0018-design-tokens.md). So the styles
of the field are outside them too, but in a CSS file and with our tokens.

## Consequences

One comment looks the same while it is read and written. Tables show as text in the font of code,
and code in a comment has no syntax colors.

## Alternatives considered

A plain field that turns into rendered text when the reader leaves it needs no editor, but its
height changes with every edit, and a click has to find its place in other text.

ProseMirror edits a document and not its text, so Markdown has to be written anew from it. That can
change what the reader typed.
