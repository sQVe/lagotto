# ADR 0012: Isolate development servers and Electron state by worktree

**Date**: 2026-12-21\
**Status**: Accepted

## Context

T3 can run several checkouts at once. They need predictable URLs and separate profiles.

## Decision

Derive the first loopback port from the checkout path, advance on conflicts and record the bound
address in that checkout. Keep Electron data there too. Build main and preload with Vite Plus and
use its dev server for the renderer.

## Consequences

The same checkout can run the browser and desktop together. A preview must read the live URL.

## Alternatives considered

A fixed preview URL would route concurrent threads to the same checkout. A separate Electron bundler
would duplicate a build pipeline that handles both entry formats.
