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

The host opens the repository that it was started for, if any, those that the reader opened before,
and those of a folder that they pick or drop. Electron's main process shows the dialog, and the
preload reads the path of a dropped folder from the file itself, so the page cannot make one up. The
page can ask for another worktree of these by folder, but the host opens only what Git lists as one.
Another repository can take the place of a folder, and Git can start programs that it names. The
host therefore first asks Git which repository a folder belongs to, which starts none. So a page
never decides where Git runs. A browser does not say where a folder is, so the preview has no way to
open another project.

## Consequences

Both clients use the same schemas and Git handlers. Each transport needs a contract test.

## Alternatives considered

A WebSocket in both modes would simplify transport wiring but require a local service in the shipped
app.
