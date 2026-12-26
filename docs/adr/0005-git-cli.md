# ADR 0005: Read local repositories through the installed Git CLI

**Date**: 2026-12-21\
**Status**: Accepted

## Context

Reviewers compare changes across commits and linked worktrees. A difference in how tools interpret a
rename can change what a reviewer sees.

## Decision

Read local repositories through the installed `git` command using Effect’s process APIs. This keeps
worktree handling and diff generation with the reviewer’s Git implementation.

Set the options that would keep Lagotto from reading a patch or from pairing it with its file, such
as prefixes, colors, the form of submodules, and external diff and text conversion programs. Leave
the settings that decide what the content is, such as filters, ignored files and replaced objects,
to the reader.

Read paths as UTF-8, because other names are rare. Carrying the raw bytes from Git to the window
would touch every part that handles a path.

When `core.worktree` puts the files in a folder without the `.git` of their repository, run Git in a
temporary folder whose `.git` file points to it. Setting `GIT_DIR` for every command would also
reach the commands for submodules and for our own temporary repositories.

## Consequences

Lagotto can follow Git’s support for repository formats. It must locate Git and pay the cost of
starting a process for each invocation. A new Git setting for the form of patches can break reading
until we set that one too. An untracked file whose name is not UTF-8 shows as one that cannot be
read.

## Alternatives considered

An embedded Git library would avoid process startup but could produce different patches from the
reviewer’s Git installation.
