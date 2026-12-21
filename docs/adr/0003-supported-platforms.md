# ADR 0003: Support Linux and macOS only

**Date**: 2026-12-21\
**Status**: Accepted

## Context

Desktop support includes packaging the app, finding local executables and testing Git behavior on
each operating system.

## Decision

Support Linux and macOS only to keep that work manageable.

## Consequences

We can concentrate verification on two platforms. Windows users cannot rely on Lagotto working on
their machines.

## Alternatives considered

Shipping on Windows too would reach more reviewers but add another set of path, line ending and
executable lookup cases to test.
