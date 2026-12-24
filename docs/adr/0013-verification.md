# ADR 0013: Keep repeatable review journeys with disposable repositories

**Date**: 2026-12-21\
**Status**: Accepted

## Context

Live branches change between checks. A component test alone cannot check text selection across
scrolling or the Electron preload.

## Decision

Keep setup and journeys in verification/. Generate a temporary Git repository for both automated
tests and interactive checks. Exercise the real interface in T3 and Electron.

## Consequences

The fixture and journey must agree. Desktop checks run locally because they need a display. Unit
tests run without a browser, so what depends on layout, focus or real selection is a step in a
journey. Nothing repeats those steps on each change, so whoever changes such a part has to.

## Alternatives considered

A static patch would make the scene repeatable but leave Git and transport behavior unchecked.
