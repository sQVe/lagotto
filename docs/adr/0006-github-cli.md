# ADR 0006: Access GitHub through the installed GitHub CLI

**Date**: 2026-12-21\
**Status**: Accepted

## Context

Reviewers need to inspect GitHub pull requests without switching branches or disturbing local
changes.

## Decision

Access GitHub through the installed GitHub CLI (`gh`) to reuse its sign-in flow and account
selection.

## Consequences

Lagotto can request pull request data without managing GitHub credentials. GitHub reviews require a
configured CLI, while local reviews remain independent of it.

## Alternatives considered

Calling GitHub’s APIs directly would avoid starting a process for each request but make Lagotto
responsible for supplying credentials.
