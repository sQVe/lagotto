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

In Electron the host runs in a utility process. It starts Git hundreds of times to list the branches
of a repository with many worktrees, and each start holds up the process that it is in. In the main
process that would stop key presses and new frames. The main process passes on the port, and answers
the host when it needs a folder from the reader. It waits for the host to end before it quits, so
that running saves finish.

The host opens the repository that it was started for, if any, those that the reader opened before,
and those of a folder that they pick, drop or send with `pnpm start --open`. Electron's main process
shows the dialog and receives a sent folder. The preload reads the path of a dropped folder from the
file itself, so the page cannot make one up. The page can ask for another worktree of these by
folder, but the host opens only what Git lists as one. Another repository can take the place of a
folder, and Git can start programs that it names. The host therefore first asks Git which repository
a folder belongs to, which starts none. So a page never decides where Git runs. A browser does not
say where a folder is, so the preview has no way to open another project.

## Consequences

Both clients use the same schemas and Git handlers. Each transport needs a contract test. The app
ends when the host does, because a window without it can show nothing new.

## Alternatives considered

A WebSocket in both modes would simplify transport wiring but require a local service in the shipped
app.

The host in the main process would need no messages between the two. Starting fewer programs at once
would shorten each pause there but not remove it, and make the list slower.
