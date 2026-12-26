# ADR 0031: Copy the icons we use from Lucide

**Date**: 2026-12-24\
**Status**: Accepted

## Context

Icons drawn one at a time do not look like one family, and a vague one leaves the reader guessing.

## Decision

Take the icons that Lagotto draws from Lucide. The arrows of folders come with Pierre Trees. Copy
the paths of the ones we use into one source file, with the license, instead of adding a package.
Change a path only when the icon is unclear at the size we draw it, or to cross it out.

## Consequences

The icons share one style, and a new one is a matter of finding it. The same paths work in views, in
plain DOM nodes and in the shadow DOM. We copy corrections by hand, and the license text stays with
the paths.

## Alternatives considered

Lucide's package would update by itself, but it is one more dependency for a few dozen short paths.

Drawing our own would fit Lagotto exactly, but each icon takes design work and has to match the
rest.
