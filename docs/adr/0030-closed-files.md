# ADR 0030: Keep a closed file closed until the reader opens it

**Date**: 2026-12-24\
**Status**: Accepted

## Context

A file closes when it is viewed, and generated files start closed. Reviewers still pass through them
with the hotkeys, the file list and Ctrl+P. When going to a file also opened it, a viewed file
looked as if it had never closed.

## Decision

Going to a file never opens it, whichever way the reader gets there. A closed file opens when the
reader asks for its content: from its header or menu, with Expand all files, by taking back its
viewed mark, or by going to a text match in it. Typing a search does not open it.

Generated files start closed and say why in their header. A viewed file that has changed starts
open, because there is something new to read.

## Consequences

Closing means the same everywhere, and the reader can walk past files that are done. Reading a
closed file again takes one more step.

## Alternatives considered

Opening a file that is picked by name saves that step, because a reader who picks it probably wants
to read it. The same file would then open or stay closed depending on how the reader got there.
