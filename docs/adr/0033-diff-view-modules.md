# ADR 0033: List each part of the diff view as a module

**Date**: 2026-12-24\
**Status**: Accepted

## Context

The diff view is the largest part of the interface. One row in the
[import table](../stomme/shared/adr/0016-module-import-table.md) can cover a whole folder.

## Decision

Give each part of the diff view, and each loose file in it, a row of its own. A new file then needs
a row or a place in a part that has one, and the table shows which parts depend on each other.

## Consequences

A new part cannot appear unnoticed, but a part that is a folder can still grow. An import between
two parts is a choice that review can see. Loops between parts show in the table too, and some are
there today. Adding or moving a loose file means editing the table.

## Alternatives considered

One row for the whole folder needs no upkeep, but would accept any new file in it and hide how its
parts depend on each other.
