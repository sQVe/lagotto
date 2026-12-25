# ADR 0042: Find similar edits by the words that were swapped

**Date**: 2026-12-25\
**Status**: Accepted

## Context

A change often repeats one edit in many places. The reader wants to know where else it was made, and
where the same code was changed in another way. A text search finds neither, because it does not
know what the text replaced.

## Decision

Pair each removed line with the added line at the same place in its change, and cut off what both
start and end with. What is left is the swap. Two edits are the same when their swaps are. An edit
that changed the same words, or a part of them, into something else counts as changed differently.
The lines around them do not matter. It must keep a word of its line, because lines that share none
are mostly paired by accident. List those with the same new words first, then the others, because an
exception is easiest to see after the rule.

Count a swap of one word too, because most repeated edits are small. Leave out quotes and brackets
around the words, because they are only a part of the swap when they changed too.

Never say that a place is wrong or that the list is complete. Lagotto compares text and does not
know what the author meant. Say which files were left out.

Ask from the diff, about the selected lines or the current change. The same key closes the list from
inside it, as Ctrl+F closes the search. Close the list when newer changes load, because its lines
are those of the older version.

## Consequences

It works for every language and needs no index. It reads the diff of each file again for each
question, and a newer question stops an older one.

Code that was only added has nothing to compare. When a change adds or removes lines in the middle,
the lines after them are paired with the wrong ones, and their edits are missed.

## Alternatives considered

Comparing whole lines is simpler, but finds only edits in lines that are otherwise the same.

Comparing syntax trees would pair lines better, but needs a parser for each language.
