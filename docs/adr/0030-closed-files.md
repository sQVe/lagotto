# ADR 0030: Keep a closed file closed until the reader opens it

**Date**: 2026-12-24\
**Status**: Accepted

## Context

A file closes when it is viewed, after a [short pause](./0004-diff-renderer.md) when Space finished
it, and generated files start closed. Reviewers still pass through them with the hotkeys, the file
list and Ctrl+P. When going to a file also opened it, a viewed file looked as if it had never
closed.

## Decision

Going to a file never opens it, whichever way the reader gets there. A closed file opens when the
reader asks for its content: from its header or menu, with Expand all files, by taking back its
viewed mark, or by going to a text match in it. Typing a search does not open it.

A file that becomes the only one in the diff opens, however it got there. The page below its header
would otherwise be empty, which looks like a fault, and there is nothing to walk past. That holds
for the only file of a branch, for a file from [Done](./0017-file-tree.md), for one file at a time,
for a single selected file and for a file beside the diff. The reader can still close it. It opens
again when they come back to it or load newer changes.

Generated files start closed and say why in their header. A viewed file that has changed starts
open, because there is something new to read.

## Consequences

Closing means the same in the whole review, and the reader can walk past closed files. Reading one
of them takes one more step.

## Alternatives considered

Opening a file that is picked by name saves that step, because a reader who picks it probably wants
to read it. The same file among the others would then open or stay closed depending on how the
reader got there.
