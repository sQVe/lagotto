# ADR 0034: Recognize commented lines by their code and the code around them

**Date**: 2026-12-24\
**Status**: Accepted

## Context

A reviewer writes comments, and the author then edits the same files. A comment holds the reviewer's
own words, so losing one is worse than showing it at a line that moved. A comment that silently sits
at the wrong code is misleading too.

## Decision

Save each comment with the code of its lines, a few lines around them, their line numbers, and
whether they are in the old or the new version. One comment can quote several ranges of one file.

When the review loads, look for that code, and also for other code that took its place. Compare the
two by how much of the code around the comment is still beside each, and pick the code itself unless
the other place fits better. So a line that was edited is not mistaken for the same line somewhere
else, and a line that others were added beside is not taken for an edited one.

Code that is repeated needs more care, because an author often fixes the commented copy and leaves
the others. So save how alike the other copies were, and follow only a copy that fits better than
they did. While there are as many copies as before, none has to be chosen: the commented one is
still the same one, counted from the top. That says nothing when other code is around that one, or
when another copy has more of the code that was around the comment. Save too how alike any other
place in the file was, because a place that fits no better says nothing.

An author often gives code another indent, such as by putting it in a block. So also look for the
code and the code around it without their indent, and allow for new lines between them. When that
finds one place that is clearly the code, put the comment there and say that the lines changed. It
can also be a copy, so stay at the old place when that still has as much of the code around it.

Otherwise put the comment at the lines that took the place of the code, or at the line above when
nothing did. Say that the lines changed and show the code that the comment was about. Never drop a
comment because its place is a guess. This is the opposite of a viewed mark, which
[ADR 0023](./0023-viewed-files.md) drops when it is uncertain. The old lines of a comment are those
of the base, which can differ while nobody edits the file. So while its new lines are the same, say
nothing and show it at those.

A comment can be about some characters of its lines. Save the whole lines all the same, and where
the characters start and end. When the lines change but the characters are still in their place
once, the comment is about them still, so follow them and say nothing. Say that they changed when
they are gone, when they are there more than once now or were at first, or when they became part of
a longer word or number. Say so too when the same characters stood in a line beside them that has
also changed, or in a place that was as much alike, because those can have taken their place.

A comment can also be about a whole file or the whole review. Save which of the three it is about,
instead of leaving out the lines, so that a comment that lost its lines is an error and not one on a
file. A whole file is found by its name, also after a rename, and nothing says that it changed,
because almost every file does.

What a comment is about is set when it is written. Editing its text later does not change that, and
neither does undoing a delete.

Send the text the window last read or saved with each edit. Compare it with the saved text while
holding the file lock. If another window changed the comment, keep the edit just after it, about the
same code. Tell the reader. A delete leaves the newer text alone. An edit after a delete brings the
comment back. A text already saved needs no second copy.

The window names the second comment before it sends the edit. Send the same name again until the
save is confirmed, because the window can close or the host can restart before the answer arrives.
Keep the editor with its own text when both comments appear at the next load. A box can still show
the old text while a new diff is drawn, and a review comment keeps its draft across loads. So the
box reports the text it edited. The list takes the loaded text even while the box is open.

Offer Undo only for comments that went away. Restoring one must also keep any newer text.

Read the quoted lines from the snapshot of [ADR 0014](./0014-review-snapshot.md), which holds what
the reviewer saw. The host reads both versions of a commented file again at each load, because the
hidden lines can have comments too.

Keep one versioned file of comments for each repository and branch, next to the viewed marks but
apart from them. Never empty it after some time, and never replace one that cannot be read. Say
where it is instead, and save no comments until it is repaired or moved away. Keep reading every
older format, because nobody can write the comments again. A comment whose file has left the diff
stays saved.

## Consequences

Comments survive edits, rebases and renames that Git recognizes. A file that is new in the review
has no older name to go by, so renaming it hides its comments until it gets its name back. Renaming
the branch or moving the repository hides them, as it does for viewed marks.

A guess can be wrong when a file is rewritten, but the quoted code shows what was meant. The files
stay until the reviewer deletes the comments.

## Alternatives considered

Saving the whole file and comparing it would find a few more lines that did not change. On random
edits to repeated code it chose the wrong copy no less often, and it saves much more.

Line numbers alone need no search, but go wrong with the first line that is added above.

The fingerprints of ADR 0023 are smaller, but cannot show the code that a comment was about. They
also cover only changed lines.

Saving comments in the repository would let others read them, but would put files in the author's
working tree.

Reading on focus or pushing changes to other windows still leaves time for two edits to cross.
Locking the editor would stop someone writing, and merging words could change what they meant.
