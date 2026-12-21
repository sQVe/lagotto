# ADR 0001: Use Electron as the desktop runtime

**Date**: 2026-12-21\
**Status**: Accepted

## Context

Lagotto needs to run local tools and display large diffs consistently across operating systems.

## Decision

Use Electron so the desktop host can run tools through Node.js and the UI can target one version of
Chromium.

## Consequences

The host and UI can share TypeScript types. Shipping Chromium adds to the download size, and diff
data must cross a process boundary.

## Alternatives considered

Tauri would reduce the bundle size by using system webviews. We would have to account for different
rendering engines and maintain a Rust host.
