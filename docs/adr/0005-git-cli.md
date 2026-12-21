# ADR 0005: Read local repositories through the installed Git CLI

**Date**: 2026-12-21\
**Status**: Accepted

## Context

Reviewers compare changes across commits and linked worktrees. A difference in how tools interpret a
rename can change what a reviewer sees.

## Decision

Read local repositories through the installed `git` command using Effect’s process APIs. This keeps
worktree handling and diff generation with the reviewer’s Git implementation.

## Consequences

Lagotto can follow Git’s support for repository formats. It must locate Git and pay the cost of
starting a process for each invocation.

## Alternatives considered

An embedded Git library would avoid process startup but could produce different patches from the
reviewer’s Git installation.
