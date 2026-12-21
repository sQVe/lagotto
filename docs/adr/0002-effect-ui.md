# ADR 0002: Build the application interface with Effect UI

**Date**: 2026-12-21\
**Status**: Accepted

## Context

Review state changes as users navigate files and background work finishes. We need to test how those
events interact.

## Decision

Build the interface with Effect UI. Its update functions make state transitions explicit and its
commands integrate with Effect services.

## Consequences

We can test sequences of events without launching a desktop window. The UI APIs are unstable, so
upgrades may require component changes.

## Alternatives considered

React offers more ready-made components. We would have to choose how to connect their state and
lifetimes to Effect services.
