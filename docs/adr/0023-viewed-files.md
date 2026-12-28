# ADR 0023: Recognize viewed files and lines by what they change

**Date**: 2026-12-23\
**Status**: Accepted

## Context

A reviewer marks files as viewed and comes back days later. By then the author has pushed, the base
has moved, and the review may be open in another worktree. A mark on something the reviewer never
read is worse than a mark that is lost.

## Decision

Save a short fingerprint of each changed line with the mark, in the order of the diff. A file is
still viewed when the review loads if it changes exactly those lines. Line numbers and unchanged
lines do not count, so commits elsewhere in the file keep the mark. Renames and modes count too, and
so does the content of a file whose lines Git does not show, such as a picture.

The base can move while the file stays as it is, and then it changes other lines. So save a
fingerprint of all that the file holds too, and which of its lines were viewed. While that is the
same, the file was not edited, and its line numbers say exactly what was read, against any base. A
removed line has no number in the file, so save the number of the line after it, with its
fingerprint. When equal lines were removed in one place and only some are viewed, save which ones.
Those only count where the same block was removed. A line that was on screen as unchanged counts
apart, and not where another base shows it as a change. A mark changes only what is saved about its
own lines. The file is viewed when nothing it changes is left to read, and otherwise it is viewed in
part. Neither counts as a change to view again. A rename, a mode or a picture that the reader has
not seen keeps the file from being viewed. When no lines are left, the file says that it changed, so
that the reader finds out. A file viewed in part is only completed by another base when every line
there was viewed and nothing but lines changes. Otherwise it stays in part, also with no lines left,
because the reader never said that they were done with it.

A file viewed in part keeps the fingerprints of all its changed lines too, and says which of them
are viewed. When the diff changes, a mark goes to a new line only when it is certain which line it
was. A line that occurs once in both diffs is certain, as long as the order stays. Between two such
lines, or between one and the start or end of the diff, the others are certain when none of them
changed. All other marks are dropped.

The host adds a mark to what is saved, and says itself when a file is complete, because another
window can have changed the marks since. Each file keeps the time when its review was opened. A
window opened earlier adds its marks to the later diff instead of replacing it.

Keep one history per open review. Undo and redo change only the marks that a step changed, so
earlier marks stay. Match those lines across loads as for saved marks. A new step after undo
replaces the steps that could be redone.

Part a change where viewed lines meet lines that are left, and show each part as a change of its
own. What is left on either side of viewed lines is then read and marked by itself, and a mark in
the middle can be taken back alone. The parts join when all their lines are viewed again, or none
are. Side by side, a row counts as viewed when both of its lines are, so marking one version of an
edit does not part it.

Marks belong to lines, not to changes. A change can split or join with another when lines are added,
or when the layout or the whitespace shown is different. A rendered document does not show every
changed line, such as one in a comment. Only a mark on the whole file covers those.

Fingerprint the diff with its whitespace changes, whatever is on screen, so that hiding them never
changes a mark. When code moves into a block, the diff without them can show a brace as added that
the other one finds unchanged. Save such lines apart, after the others. They keep their marks, but
do not decide whether a file is still viewed.

While whitespace changes are hidden, the lines on screen finish a file. That mark covers the hidden
changes too, because the header of the file says that there are some.

Take the fingerprints from the snapshot of [ADR 0014](./0014-review-snapshot.md), which holds what
the reviewer saw. The working file can be newer.

The host keeps one versioned file for each repository and branch, saved like the choices in
[ADR 0022](./0022-saved-choices.md). Worktrees share the repository's Git folder, so they share the
marks. Without a branch, the marks belong to the worktree. The time of the file says when somebody
last opened the branch, and the host empties it after 90 days. It never deletes the file, because
another window could save a mark in between. The branch that the reader chose to compare with, from
[ADR 0026](./0026-compared-changes.md), is in this file too, so that both are forgotten together.

The same file lists the files that the reader wants to review, in order, with those that were put
off. Each save says which files moved and which followed them. The host puts the moved files before
the next one that still waits, or last if none does. The others stay where they are, so two windows
can sort at the same time. A file leaves the list when all of it is viewed. When it changes after
that, the host puts it first, because the reader has begun it, until the reader takes it out of the
list. A mark on one of several such files saves their order, as a move does. Git shows a deleted
file as another one, so that one starts outside the list.

When Git shows a file as renamed, what is saved under its old name goes with it: its marks, its
place in the list and that it was cleared. The rename itself then counts like a new mode, so a
viewed file comes back first in the list with no lines left. What is saved under the new name
already wins, and so does a mark under the old name from a window that was opened later. The host
moves what is saved with the next mark or move of that file, so loading writes nothing.

Files that were cleared without reading them are in a list of their own, so clearing never touches a
mark. Each has one fingerprint for all that it changes and one for all that it holds, which is
enough to tell that it changed. A file with viewed lines is not cleared, whatever that list says,
because another window can have marked them. Clearing also leaves files that another window viewed
or put in the queue since. Any later mark or move takes a file off the list.

## Consequences

Marks survive a rebase, a merge and an amended commit. Moving or renaming the repository, or
renaming the branch, loses them. An older Lagotto on the same machine stops saving marks on a branch
that a newer one has saved.

A file that another base completed has no mark on the whole of it. After an edit it says that it
changed, but does not go first in the queue.

A viewed file can say that it changed without an edit, when the base takes over all its lines and
only a rename or a mode is left. So can a file that was finished against another base than the one
that shows its mode. The reader then looks once more, which costs less than a rename that nobody
saw.

Git names the file as it is in the base, not each name it had on the branch. So marks made after a
rename are lost when the file gets another name again, or its old one back. So are those on a new
file that is renamed. A place in the queue has no time, so a window that was opened before the file
got its old name back can take that place to the other name.

Marking lines changes how many changes a file has. To finish a change that is viewed in the middle
takes Space twice, once for each side.

Moving code within a file can drop the marks on it. So does an edit between lines that look alike,
such as closing braces.

A review with many viewed lines opens more slowly, by about two seconds for a million of them. The
file grows with the lines viewed, and each new mark writes all of it again.

## Alternatives considered

One fingerprint for each file is smaller, but a small edit would then hide which lines are new.

A change that is viewed in part could stay one. Space then marks all that is left of it at once, but
the viewed lines cannot be unmarked by themselves, and the frame goes around lines that the reader
is done with.

A mark could go to any line with the same text. In a file with three equal changes, that would show
one as viewed that nobody read.

Saving the commit that was viewed needs no fingerprints. It misses edits that are not committed, and
a rebase can remove the commit.
