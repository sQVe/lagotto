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

## Consequences

A review holds only what the branch changes, also after the base has moved. It can start before
anything is committed. The reviewer cannot see which changes are committed. A base that has not been
fetched is an old one, because Lagotto does not fetch.

A path that was deleted in the index and then made again shows as two files. One untracked file that
cannot be read says so in the list, and the rest of the review opens.

## Alternatives considered

Comparing with the tip of the base would also show what others changed there since, as if the branch
undid it.

Comparing only commits would match a pull request, but leave out the work that is not committed yet.
