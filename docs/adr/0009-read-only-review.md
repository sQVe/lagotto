# ADR 0009: Give AI reviewers read-only access to the repository

**Date**: 2026-12-21\
**Status**: Accepted

## Context

A change can break a caller outside the diff. An agent investigating that risk must leave the work
under review intact.

## Decision

Give AI reviewers read-only access to the repository, including related files and Git history. Leave
edits to the reviewer’s coding session.

## Consequences

Agents can trace callers and inspect earlier decisions. Lagotto must enforce the access boundary,
and reviewers must hand off feedback to get fixes applied.

## Alternatives considered

Restricting agents to the patch would expose less context but prevent them from checking assumptions
against unchanged code.
