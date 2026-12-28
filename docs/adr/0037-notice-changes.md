# ADR 0037: Ask Git now and then what changed

**Date**: 2026-12-25\
**Status**: Accepted

## Context

A review is a snapshot, so it goes out of date while a coding agent still works on the branch. The
reader needs to know that, and how much changed. An agent can save many files every second, and the
answer must not disturb the reading or slow the computer down.

## Decision

While the window is visible, ask Git what differs from the base, and compare the answer with the
same one from when the review was loaded. Find the base again in the way of
[ADR 0026](./0026-compared-changes.md), with the commit of the review as the last one. So a parent
branch that moves, is rewritten or is deleted says nothing on its own, until it takes in the commits
of this branch. Only content, file modes and names count. A file that is saved again without a
change does not, and a file that is put back stops counting.

Let Git list the files, and compare the bytes on the disk ourselves. Asking Git for the id of an
edited file would run its filters, which can be slow, and can give another answer than the diff for
line endings. For the same reason, Git says whether a file differs that was only touched. Code that
a branch hides from Git counts too, because the review shows it
([ADR 0015](./0015-checkout-trust.md)).

Take the first answer just before the review is read. An edit between the two then counts as a
change too early, which a load clears.

Never write to the repository by itself, also not when a review loads or the list of branches opens.
Only a branch from another computer does, when the reader asks for it or loads what was pushed
([ADR 0052](./0052-t3-connection.md)). `git diff` locks the index to refresh it, so it gets a copy.
Otherwise a `git add` or a commit at the same moment could fail.

Wait two seconds between checks, or 20 times as long as the last one took when that is more, but at
most a minute. Read a file again only when its size, times or place on the disk changed. Say nothing
during a rebase, because its files are half done.

Another branch is another review, so name it instead of counting its files. A load stays the
reader's choice, because the text must not change under someone who reads it. Opening a thread in T3
is such a choice too, once the reader lets Lagotto follow it ([ADR 0052](./0052-t3-connection.md)).

## Consequences

Every way to edit is seen, also with an editor or a `git` command, on both platforms alike. A change
shows after about two seconds. In a repository with 100,000 files the checks took about a tenth of
one processor core.

An edit that keeps the size and both times of a file goes unseen. So does one that falls within the
first answer and is undone later. A file counts as changed when only its line endings on the disk
change, although its diff stays the same.

## Alternatives considered

Watching the files would tell sooner. Linux needs one watch for each folder and limits their number,
and macOS reports folders in its own way. Every report would still need Git to say whether it
matters, such as for ignored files.

`git status` compares with the last commit. It would miss a new commit, and count one that only
holds changes the reader has seen already.
