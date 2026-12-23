# ADR 0022: Let the host save the reader's choices in one file

**Date**: 2026-12-22\
**Status**: Accepted

## Context

The page's own storage belongs to its address. Every worktree has another port and Electron another
profile, so the same reader got different choices in each.

## Decision

The host saves the choices in one versioned JSON file in Lagotto's data folder. The folder follows
the system: `XDG_DATA_HOME` when it is set, otherwise the usual place on Linux and macOS. It is the
same for the browser, Electron and every repository.

A window sends only what the reader changed. The host adds it to what the file holds at that moment,
under a lock that all hosts share, and replaces the file in one step.

What to hide depends on how a repository names its files, so the file keeps it for each repository.
A repository goes by its shared Git folder, as for [viewed files](./0023-viewed-files.md), so all
its worktrees hide the same. Every other choice is the same everywhere, also what to hide in all
repositories.

A file that cannot be used never stops a review. The page uses the defaults and says what is wrong.
The next choice replaces a damaged or too old file. A file from a newer Lagotto, or one that cannot
be opened, is left alone, and nothing is saved until that is fixed.

## Consequences

Windows do not lose each other's choices, but an open window shows another one's choice only after a
reload. Each new choice changes the version, so an older checkout stops saving once a newer one has
saved. Development shares the choices with everyday use unless `XDG_DATA_HOME` says otherwise.

## Alternatives considered

Electron's own data folder needs no code to find, but the browser has none, and
[ADR 0012](./0012-worktree-development.md) keeps it separate for each worktree.

A file for each choice needs no lock, but a version for each and many files to explain when
something is wrong.
