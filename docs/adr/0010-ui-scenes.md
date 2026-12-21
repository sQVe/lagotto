# ADR 0010: Build repeatable UI scenes with real components and controlled data

**Date**: 2026-12-21\
**Status**: Accepted

## Context

Scrolling, selection and inline comments can interact in ways that component tests alone cannot
show. A live repository can change between checks.

## Decision

Build repeatable UI scenes from real components and controlled review data so the same interaction
can be checked after a change.

## Consequences

We can reproduce difficult cases in an isolated desktop window. Maintaining representative examples
takes work as the review model evolves.

## Alternatives considered

Static mockups would be cheaper to create but could not reveal how the running viewer handles input.
