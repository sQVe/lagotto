# ADR 0011: Share one review contract across desktop and browser

**Date**: 2026-12-21\
**Status**: Accepted

## Context

The browser preview needs the same repository data as Electron. A listener in the shipped app would
give other processes a route to private changes.

## Decision

Define review operations once with Effect RPC. Electron transfers a MessagePort through its
sandboxed preload. Only the development browser server accepts WebSockets, on loopback with an exact
origin and host check.

The host opens the repository that it was started in. The page can ask for another worktree of it by
folder, but the host opens only what Git lists as one. So a page never decides where Git runs.

## Consequences

Both clients use the same schemas and Git handlers. Each transport needs a contract test.

## Alternatives considered

A WebSocket in both modes would simplify transport wiring but require a local service in the shipped
app.
