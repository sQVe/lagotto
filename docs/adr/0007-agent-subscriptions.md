# ADR 0007: Use existing coding agent subscriptions

**Date**: 2026-12-21\
**Status**: Accepted

## Context

Reviewers already pay for coding agents. Starting a review must not create a second bill for model
usage.

## Decision

Use only the reviewer’s existing coding agent subscription for AI review. Leave sign-in to the
provider.

## Consequences

Each integration needs a way to run reviews under that subscription. If none is available, manual
review must still work.

## Alternatives considered

A separately billed API could cover gaps in subscription access but would expose reviewers to extra
charges.
