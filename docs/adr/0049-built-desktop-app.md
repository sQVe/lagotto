# ADR 0049: Start the desktop app from a build

**Date**: 2026-12-27\
**Status**: Accepted

## Context

A development server hands the page every source file by itself. That takes most of the time between
starting Lagotto and seeing a review, each time, and only somebody who changes Lagotto gains from
it.

## Decision

Give readers `pnpm start`, which builds the app once for each version and then runs the files of
that build. Keep the development servers of [ADR 0012](./0012-worktree-development.md) for work on
Lagotto.

A version is the commit that is checked out. With files that differ from it, build on every start.
Remember the version only when the whole build succeeded, and start nothing when it failed. An older
version could look like the new one.

Let the page load its files from an address of its own, `lagotto://app`, which the main process
answers with files from the build alone. The page then has an origin, so its policy on what it may
load works as it does in development, and no other program can reach it.

Let another program open a folder with `pnpm start --open <folder>`, such as an action in T3. It
shows the folder in the window that is open, so the reader keeps one Lagotto, and starts Lagotto
only when none runs. Lagotto then runs apart from the program that asked, which can close its
terminal.

Pass the folder on in a file of the checkout. The window takes it once its page can show it, so
nothing is lost while Lagotto builds, starts or loads, and no port or socket opens. The command
waits for that, and says so when it does not happen. Of several folders at once, only the last one
counts.

## Consequences

The app starts without a server, and the first start of a version takes a few seconds more. The page
runs from bundled files here and from single ones in development, so a change to how it loads a
worker, a font or a picture needs a check in both.

## Alternatives considered

Electron can pass a folder on from a second start of the app. That start needs a build that fits the
open window, and what it sends is lost when the page is not ready.

A link such as `lagotto://open` would work from any program, but needs an installed package to
register it, and T3 opens no such links.

Files opened directly, with `file:`, have no origin, so the browser refuses modules and workers.

A local server for the built files would work as in development, but give other programs a way in.

An installed package would need builds, signing and updates for each system before anybody asked for
one.
