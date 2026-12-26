# ADR 0043: Read files that did not change from the base

**Date**: 2026-12-25\
**Status**: Accepted

## Context

A reader often needs code that the branch did not touch, such as the function that a changed line
calls. An open review must not change while it is read, and a file in the project can change at any
time.

## Decision

Read such a file from the commit that the review compares with. The file is the same there, or it
would be in the review. A later edit then cannot reach the open review. Once newer changes are
loaded, a file that did change opens as a changed one.

Give it to the page as a diff in which no line changed, so that one component draws all code.

Open it beside the diff and never in it, because the diff holds only what the branch changed. It is
only there to read. It has no Viewed checkbox and takes no comments, because both belong to the
change.

List only what Git knows, so that nothing ignored, such as a file with secrets, shows up. Find the
files in the host, because a large project has too many paths to send to the page.

## Consequences

Lagotto opens no file of the project for this, and follows no link out of it. A file that is new and
ignored, or that lies in a submodule, cannot be opened. A picture, a file that is not text and a
file over 5 MB show a message instead.

## Alternatives considered

Reading the file from the project shows its latest text, but that can differ from what the open
review was made of.

Adding the file to the diff needs no second area, but mixes what changed with what did not.
