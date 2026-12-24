# ADR 0028: Highlight code with WebAssembly

**Date**: 2026-12-24\
**Status**: Accepted

## Context

Highlighting pages with JavaScript on the thread that draws the window made scrolling fall behind in
large reviews and left empty gaps.

## Decision

Highlight code with the WebAssembly highlighter that comes with Pierre Diffs, and keep its results.
Let the content security policy compile WebAssembly with `'wasm-unsafe-eval'`. Scripts still come
only from the app itself, and `eval` stays blocked.

Highlight a page of ordinary size on the thread that draws, because that takes less time than asking
a worker and shows the colors at once. Send only a page with a lot of text to a small pool of
workers.

## Consequences

Coming back to code that is already highlighted costs little. The results and the workers use memory
while the review is open. A page that goes to a worker shows without colors for a moment.

The policy is a little wider than before, so a script that already runs in the page could also run
WebAssembly. Where WebAssembly is missing, the JavaScript highlighter takes over.

## Alternatives considered

The JavaScript highlighter needs no change to the policy, but it is slower.

Sending every page to a worker would keep the drawing thread free, but each page would show without
colors first.
