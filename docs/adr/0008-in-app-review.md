# ADR 0008: Start AI reviews inside Lagotto

**Date**: 2026-12-21\
**Status**: Accepted

## Context

A reviewer has already chosen the changes to inspect in Lagotto. Repeating that choice in a separate
agent session risks reviewing different changes.

## Decision

Start AI reviews inside Lagotto and return findings to the same review so they stay connected to the
selected changes.

## Consequences

Reviewers can stay with the diff. Lagotto must pass the review context to each supported agent and
associate its findings with the right changes.

## Alternatives considered

An agent-side command could simplify integration but would require the reviewer to switch tools and
initiate the review there.
