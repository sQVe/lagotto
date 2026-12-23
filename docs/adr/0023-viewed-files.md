# ADR 0023: Recognize viewed files by what they change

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

Take the fingerprints from the snapshot of [ADR 0014](./0014-review-snapshot.md), which holds what
the reviewer saw. The working file can be newer.

The host keeps one versioned file for each repository and branch, saved like the choices in
[ADR 0022](./0022-saved-choices.md). Worktrees share the repository's Git folder, so they share the
marks. Without a branch, the marks belong to the worktree. The time of the file says when somebody
last opened the branch, and the host empties it after 90 days. It never deletes the file, because
another window could save a mark in between.

## Consequences

Marks survive a rebase, a merge and an amended commit. Moving or renaming the repository, or
renaming the branch, loses them. An older Lagotto on the same machine stops saving marks on a branch
that a newer one has saved.

A review with many viewed lines opens more slowly, by about two seconds for a million of them. The
file grows with the lines viewed, and each new mark writes all of it again.

## Alternatives considered

One fingerprint for each file is smaller, but a small edit would then hide which lines are new.

Saving the commit that was viewed needs no fingerprints. It misses edits that are not committed, and
a rebase can remove the commit.
