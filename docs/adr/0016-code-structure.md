# ADR 0016: Read code structure from syntax trees

**Date**: 2026-12-22\
**Status**: Accepted

## Context

A reviewer needs to know where a changed name is defined and used, including in files outside the
diff. Text search finds the same word in comments, strings and unrelated code. The branch under
review may not build, and its dependencies may not be installed.

## Decision

Parse source files with Tree-sitter and link names with our own rules for scopes and relative
imports. Add these rules one language at a time, starting with TypeScript and JavaScript. Mark a
name that the rules cannot link as unknown and never guess. Use text search where a language has no
rules.

Follow a destructured parameter only when one call outside tests supplies it. Read explicit
properties, spreads and returned objects in the order that decides which value wins. Follow one more
such parameter at most. Keep the local definition when a step is uncertain, because another caller
or a later property can supply a different value.

Use the same trees to find where a named function, class, type or test starts and ends in hidden
lines. Git’s heading can name a different function and does not say where it ends. Read what a
function is for from the comment directly above it in those trees. Text around a hunk cannot tell
which function a comment is about.

Files such as Vue components hold code of these languages inside another one. Find by text search
which of them may use the name, and say how many, because a name that they use is not unused.

Take the parser and the grammars from `@vscode/tree-sitter-wasm`. They are WebAssembly, so one build
runs on every platform.

Where a grammar cannot read some code, count the names in that statement as unknown, because a lost
bracket can put a name in the wrong scope.

List the definition and the uses together beside the diff, because a reader compares them. A place
in a changed file moves the diff and keeps the list. Any other place opens beside the diff, so that
the reader keeps their place in the review. Show unknown places apart from the uses, under words
that say what is not known. Keep a long group of them closed, because it buries what is certain.

When only new code uses a new name, its uses do not say what it is for. Then also list who leads to
it, step by step, up to the first function that the base has too, because a reader can know that
one. Count as one step what a file declares at its top, a method of a class there, or a property of
an object there. Call it new when the base has no such name in that file, so a moved or renamed
function counts as new. Take the way with the fewest steps. Say where the way ends when the rules
cannot tell who uses the next step. Say that nothing uses a name only when no other place can, also
not by taking its whole module.

## Consequences

Name links need no project setup and run no project code. They work on a branch that does not build.
Reviewers and AI reviews can use the same links.

The rules do not infer types, so a member reached through an object often stays unknown. Each
language needs its own rules and a comparison with its language server. We also ship and update a
grammar for each language.

## Alternatives considered

The `tree-sitter` package for Node is native code, so it and each grammar need a build for every
platform.

A language server resolves types and gives more complete answers. It needs a server for each
language, often needs installed dependencies, and some servers load plugins from the project.

Text search alone works in every language but leaves the reviewer to sort out unrelated matches.

The `sem` command-line tool links functions, classes and types in many languages, also with
Tree-sitter. We would have to ship a separate program for every platform. We compared version 0.30.1
with TypeScript's compiler on Lagotto. It missed 13% of the links between top-level names, and 1.6%
of the links it gave were wrong, such as `join` from `node:path` linked to a `join` of ours. It also
cannot look up the name at a place in a file.
