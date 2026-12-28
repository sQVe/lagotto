# ADR 0025: Read what a repository hides from its default branch

**Date**: 2026-12-23\
**Status**: Accepted

## Context

A team wants to hide the same files from everyone, such as snapshots. Then the repository decides
what the reviewer sees at first, and the reviewer may not trust the branch or even the repository.

## Decision

A repository can have a `lagotto.json` in its root, with a list of patterns in `hide`. Lagotto reads
it from the tip of the default branch, and never from the branch or the working tree. It reads what
Git stores, so it never follows a link. When the reader compares with another branch, the file still
comes from the default one, because that other branch is often as new and as little reviewed. The
default branch can be one that the reader named for the project
([ADR 0026](./0026-compared-changes.md)). A branch cannot name one, so it still cannot hide its own
files.

A setting belongs either to how somebody reads or to the repository, and has one place. Only what to
hide has several: `lagotto.json`, the choice for all repositories and the one for this repository.
They come in that order, and the last place that says anything about a file decides. So the reader
can bring back what the repository hides, also one file from a folder, and the repository cannot do
the opposite.

Lagotto always says how many files are hidden and how many of them by `lagotto.json`. Show all
passes over it until the next reload.

The file has limits on its size, the number of patterns and their length. The patterns and the paths
of a review also have a limit together. A file past a limit, or one that cannot be read, hides
nothing. A name that Lagotto does not know is skipped. Each is named to the reader, and the review
opens.

Lagotto matches patterns with its own code. It never tries a way through a pattern twice, so a
pattern with many stars takes no longer than its length explains. Tests compare it with Git. Only
`?` and sets differ: they stand for a letter such as `é`, where Git counts its bytes.

## Consequences

A change to `lagotto.json` does nothing until it is in the default branch and fetched. The file has
no version, because people write it by hand. A name that a newer Lagotto adds gives a message in an
older one.

## Alternatives considered

Reading it from the merge base matches the diff, but an old branch would miss what the team hides
now.

A package for `.gitignore` patterns needs less code. It makes a regular expression of each pattern,
and one with many stars can take minutes.

JSON needs no new parser. YAML reads `*.snap` without quotes as an error, and TOML needs a package.
