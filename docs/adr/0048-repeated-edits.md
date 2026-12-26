# ADR 0048: Leave repeated edits to text search

**Date**: 2026-12-26\
**Status**: Accepted

## Context

A change often repeats one edit in many places. The reader may want to know where else it was made,
and where the same code was changed in another way. A command could look for lines where the same
words were replaced, and list them.

In real branches, most changes have no answer to that question. They only add code, or replace words
that nothing else replaces. Where an edit does repeat, the places are mostly close together or in
one file, or a search for the new text finds them. We found nothing that shows that such a list
changes a review.

## Decision

Offer no command that finds edits like the one the reader is at. Ctrl+F finds the new text in the
changes.

A command that mostly finds nothing teaches the reader not to press it, also where it would help.

## Consequences

There is one less key, menu row and list to learn, and no answers from lines that were paired by
accident.

In a large rename, the reader has no exact list of the places. A search for the new name also finds
code that was only added. Nothing points out the one place where the same code was changed
differently.

## Alternatives considered

Offering the command only where it finds something avoids empty answers, but has to compare every
change with all the others, and makes the menu differ for reasons that the reader cannot see.

Marking all the same edits as viewed at once could save work in a large rename. It needs a way to
undo it first, and does not need a list of its own.
