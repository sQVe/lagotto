# ADR 0026: Review the working tree against the merge base

**Date**: 2026-12-24\
**Status**: Accepted

## Context

A reviewer often looks at a branch before everything on it is committed, and the base branch moves
on while the work is under way.

## Decision

Compare the files in the checkout with the merge base of HEAD and the default branch. Take the
default branch from `origin/HEAD`, or local `main` without it. Show commits, staged and unstaged
changes and untracked files as one diff, because the reviewer judges the result and not the steps.

A branch can be built on another one that is not merged yet, its parent. The diff with the default
branch then also shows what belongs to the review of the parent. So the reader can choose another
branch to compare with. Lagotto never switches on its own, because a wrong guess would hide changes,
while the default branch only shows too many.

Remember the choice for each branch, with the name of the parent and the commit that the diff was
made with. Git does not store the parent of a branch, and a parent that is rebased, amended or
deleted takes its commits along. This branch still has them. So find the commit in steps on each
load:

1. Take the merge base with the parent, here or on the remote, whichever is closer to HEAD. Leave
   out commits of the default branch, because both branches can have merged them.
2. Take the commit from the last time instead when it is still in this branch and newer than that,
   or when the parent is gone. The first time, and only when both share no commits any more, ask
   `git merge-base --fork-point` for it, which knows what a branch here held before.
3. Take the merge base with the default branch instead when that already contains the commit. The
   parent is merged then, or this branch no longer builds on it. Forget the choice and say so. When
   the reader just picked that branch, stay with the one that they compared with before.

The commit is saved with the viewed marks of [ADR 0023](./0023-viewed-files.md), and Lagotto writes
nothing to the repository or to Git's settings. When the reader goes back to the default branch,
keep the parent, so that they can choose it again also after it is deleted.

List the branches in the dialog that also finds files. Start with the default branch and the parent,
the one that is not chosen first, so that the same two keys go back and forth between them. Load the
review as for newer changes, and keep the old one until then. Files that come or go with another
branch are not marked as updated, because nobody edited them. Neither are files that were edited
since, because the page cannot tell those apart.

## Consequences

A review holds only what the branch changes, also after the base has moved. It can start before
anything is committed. The reviewer cannot see which changes are committed. A base that has not been
fetched is an old one, because Lagotto does not fetch.

When the parent drops a commit on purpose, this branch still has it, and a diff with the commit from
last time hides that until this branch is rebased.

A path that was deleted in the index and then made again shows as two files. One untracked file that
cannot be read says so in the list, and the rest of the review opens.

## Alternatives considered

Comparing with the tip of the base would also show what others changed there since, as if the branch
undid it.

Comparing only commits would match a pull request, but leave out the work that is not committed yet.

Remembering only the name of the parent would show the parent's changes again after each rebase or
squash merge of it. `git merge-base --fork-point` finds the old commit, but only from a log that a
fresh clone does not have, and only while the parent exists.
