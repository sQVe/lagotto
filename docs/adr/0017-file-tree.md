# ADR 0017: Draw the file tree with Pierre Trees

**Date**: 2026-12-22\
**Status**: Accepted

## Context

Reviewers need to see where changed files sit in the project. A tree needs nested folders, keyboard
navigation and screen reader support, and must stay responsive with thousands of files.

## Decision

Draw the changed files with Pierre Trees’ JavaScript API in an Effect UI mount. Lagotto owns the
file order, the current file and the details shown on each row.

Group the files as code, tests, docs, config and generated, in that order, and show the diff in the
same order. Reviewers find fewer defects in files that come late. Decide the group from the path.
Let `linguist-generated` in `.gitattributes` overrule it, because hosting sites already read it.

## Consequences

Folder nesting, keyboard navigation and virtual scrolling come from the library. It works without
React. It brings in Preact, currently a beta release, and draws in a shadow DOM, so we style it
through its own variables and injected CSS.

A path can land in the wrong group. We join folders that hold only one folder ourselves, because the
library would join a group heading to them too.

## Alternatives considered

Extending our flat file list would add no dependency. We would have to build and maintain nesting,
keyboard navigation and accessibility ourselves.
