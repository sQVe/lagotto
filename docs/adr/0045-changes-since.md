# ADR 0045: Compare a review with one that was loaded earlier

**Date**: 2026-12-26\
**Status**: Accepted

## Context

A reviewer copies comments to a coding agent, and loads its changes when it is done. The review then
shows the whole branch again. The agent may have committed, amended, rebased or done none of these,
so no commit says what is new.

## Decision

Keep the patch of each load, compressed, with the commit that it starts from and the one that was
checked out. Rebuild the earlier version and the one on screen from their patches, and let Git show
the difference as a second diff. It has everything that changed since, whoever changed it.

Compare with the load that was on screen when the reader last copied comments, or with the one
before when they never did. Copying the same comments again says nothing new. The start moves only
when newer changes load, so copying changes nothing on screen.

Write both versions as Git trees in a temporary repository that borrows the objects of the reader's
one. Nothing is written to the reader's repository. When the base has moved, merge the earlier tree
onto the new base first. What a rebase brought in then stays out.

Where the two conflict, let the changes of the branch win, so that the comparison shows how the
conflict was solved. When the version on screen has only the side of the branch there, show the side
of the base as removed instead. A solution that leaves out what the base had is then seen, unless
the line beside it was edited too.

What a lower pull request brought to the base is not left out by the ones above it. For each file
that conflicts, find the newest version in the branch whose changes the base has already, and merge
from there. The commits of the branch can be gone after a rebase. Then nothing counts as landed,
because an edit too many is better than one that nobody sees.

When the old base is gone, there is nothing to compare with.

A patch does not hold the content of a picture. Write a stand-in that differs when its content does,
so the comparison says that it changed and no more. A stand-in knows the id of the content, so it
counts as the same file when the other version has that content.

Render the edits of Markdown as in the whole review, because the earlier version is there as text.
Show an unchanged block with a comment too, and stop there. Show a document as source when it is
only there for a comment, because it has no edits to render. Show pictures, SVG files too, without a
preview.

Show the comparison over a connection of its own, like a newer load in
[ADR 0014](./0014-review-snapshot.md). Both views belong to one loaded review, so switching reads no
working files.

Change nothing but the files on a switch. The filter, the search and the selected files stay, and so
does the mark of a file that came with the last load. A switch that also brought hidden files back
would hide what it is for. New edits in hidden files are then left out, and the number of hidden
files is what says so.

Stay in the open file, also the first time that new edits show, and also when only a comment keeps
it in the list. When it is not in the list, go to the next file that has edits. A switch back
returns to the place in the first one, unless the reader went elsewhere.

Give each view a row below the branch with its files and its added and removed lines, so that the
reader can compare their sizes without a switch. The numbers are the sum of what the headers of the
files say, so they follow the filter, the selected files and the hidden whitespace of
[ADR 0024](./0024-hidden-whitespace.md), also for the view that is not open. Viewed files still
count. A file that shows only for its comment has no edits, and does not count. Neither does one
that the reader opened from outside the filter. The whole branch keeps its row when there is nothing
earlier, so that its size is always in the same place.

Say in the row what the start is: a copy of comments, or the reader's load at a time. Only the time
of the load is saved, so a copy goes without one.

Compare each file in the comparison with the same file in the whole branch, in its header. It is the
same there when the branch had not changed the file before the start. Compare the versions and not
the counts, because two diffs can have as many lines and other code. Git must also show the same
kind of change in both, because it can find a rename in only one of them. Otherwise give its lines
in the whole branch. A file that shows only for its comment also says that it has no new edits. The
headers of the whole branch say nothing about this, so that it stays calm.

Loading newer changes keeps the view that the reader chose, because a load should not undo a choice.
Read the newer review and its comparison before showing either, so that the other view never flashes
by. Show the whole branch when no edits are left, and for another branch or base. Newer edits can
move the start, which takes the line that the reader was at out of the comparison. Go on at the
closest edit then.

Marks stay those of the whole review. A line viewed in the comparison is marked where the whole
review shows the same line. An edit that only the comparison shows, such as a line that was put
back, is not viewed with its file, and is remembered until the next load. Comments stay at their
lines too. The comparison shows their code even when nobody edited it, and the hotkeys for the next
change stop there. A file that the branch deleted before the start is there for its comment too,
still named as deleted, with the lines of the base as unchanged code. A line viewed there is that
removed line in the whole review. A picture without edits is listed for its comment, with words in
place of lines. Those lines count as not viewed until the reader has been there, because an earlier
mark says nothing about the comment. A comment on a line that was removed since stays at the red
line. When the line was removed before the start, the comment goes to the line above, with the code
it was about.

Keep the files beside the comments in the data folder, readable only by the user. Keep the last five
loads of a branch and the start, and forget them after 90 days, like the marks in
[ADR 0023](./0023-viewed-files.md).

The reader can compare the branch with another one, as [ADR 0026](./0026-compared-changes.md)
allows. Keep loads and copies apart for each of those, and compare only with a load against the same
one. Choosing another branch is no edit, and must not move the start.

## Consequences

Commits, amended commits and squashes change nothing in the comparison. The code of a branch stays
on disk for up to 90 days. Every load runs Git some more times in the background. A review of more
than 64 MB of changes is not kept.

The first load against another branch has nothing to compare with, also when Lagotto chose that
branch because the one before was merged.

When a lower pull request lands in another form than the branch has, the comparison shows the
difference. A base that holds more than the branch at the same lines can show up as an edit that
nobody made since.

## Alternatives considered

Comparing with a commit needs no saved files, but misses edits that are not committed, and a rebase
can remove the commit.

Writing each load as a tree when it opens would need no rebuilding. It would read the working files
a second time, when they can be newer, and copy every large file that Git does not track.

Comparing the two patches as text needs no trees, but shows a rebase as a change.
